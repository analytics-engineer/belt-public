"""Файловый источник (тип подключения file), форматы csv и excel.

Файлы загружаются в стейдж: user_workspace/stage/<stage_id>/ (с подпапками).
stage_id хранится в ноде-источнике; поток забирает файлы из этой папки.
"""
import csv
import io
import re
import uuid
from datetime import datetime, date, time
from pathlib import Path

STORAGE_FILE = Path(__file__).resolve()
PROJECT_ROOT = STORAGE_FILE.parents[3]
STAGE_DIR = (PROJECT_ROOT / "user_workspace" / "stage").resolve()

# Формат файлов задаётся в ноде-источнике: source_data["file_format"].
EXTENSIONS = {
    "csv": {".csv"},
    "excel": {".xlsx", ".xlsm"},
}
ALL_EXTENSIONS = set().union(*EXTENSIONS.values())

RANGE_RE = re.compile(r"^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$")


def parse_columns(columns_raw):
    if not columns_raw:
        return []

    if isinstance(columns_raw, list):
        return [str(c).strip() for c in columns_raw if str(c).strip()]

    return [
        col.strip().replace('"', "")
        for col in columns_raw.split(",")
        if col.strip()
    ]


def get_file_format(source_data):
    return source_data.get("file_format") or "csv"


def normalize_header(value):
    return str(value if value is not None else "").strip().lower()


def stage_path(stage_id):
    try:
        stage_id = str(uuid.UUID(str(stage_id)))
    except ValueError:
        raise ValueError(f"Неверный stage_id: {stage_id}")

    return STAGE_DIR / stage_id


def list_stage_files(stage_id, file_format=None):
    """Файлы стейджа: [(полный путь, путь относительно папки стейджа)]."""
    root = stage_path(stage_id)

    if not root.is_dir():
        raise ValueError(f"Папка стейджа не найдена: {stage_id}. Загрузите папку заново")

    extensions = EXTENSIONS[file_format] if file_format else ALL_EXTENSIONS

    return [
        (str(p), p.relative_to(root).as_posix())
        for p in sorted(root.rglob("*"))
        if p.is_file() and p.suffix.lower() in extensions
    ]


def check_extension(name, file_format):
    if file_format not in EXTENSIONS:
        raise ValueError(f"Неизвестный тип файла: {file_format}")

    if Path(name).suffix.lower() not in EXTENSIONS[file_format]:
        raise ValueError(
            f"Файл {name} не подходит для типа {file_format}: "
            f"нужен {', '.join(sorted(EXTENSIONS[file_format]))}"
        )


def parse_range(raw):
    """'A5:F' -> (min_col, min_row, max_col, max_row); пустые границы = None."""
    from openpyxl.utils.cell import column_index_from_string

    text = str(raw or "").strip().upper().replace("$", "")

    if not text:
        return None, None, None, None

    m = RANGE_RE.match(text)

    if not m:
        raise ValueError(f"Неверный диапазон: {raw}. Пример: A5:F или B3:H200")

    c1, r1, c2, r2 = m.groups()

    min_col = column_index_from_string(c1)
    min_row = int(r1) if r1 else 1
    max_col = column_index_from_string(c2) if c2 else None
    max_row = int(r2) if r2 else None

    if max_col is not None and max_col < min_col:
        raise ValueError(f"Неверный диапазон: {raw}")

    if max_row is not None and max_row < min_row:
        raise ValueError(f"Неверный диапазон: {raw}")

    return min_col, min_row, max_col, max_row


def is_empty_row(row):
    return all(v is None or (isinstance(v, str) and not v.strip()) for v in row)


def iter_excel_tables(source, name, sheet, cell_range):
    """Выбранный лист (пусто — первый): (sheet_name, header, rows_iterator).
    source — путь к файлу или file-like объект (превью в памяти)."""
    from openpyxl import load_workbook

    min_col, min_row, max_col, max_row = parse_range(cell_range)
    wb = load_workbook(source, read_only=True, data_only=True)

    try:
        sheet = str(sheet or "").strip() or wb.sheetnames[0]

        if sheet not in wb.sheetnames:
            raise ValueError(f"В файле {name} нет листа '{sheet}'")

        rows = wb[sheet].iter_rows(
            min_row=min_row,
            max_row=max_row,
            min_col=min_col,
            max_col=max_col,
            values_only=True,
        )

        header = None
        for row in rows:
            if not is_empty_row(row):
                header = list(row)
                break

        if header is not None:
            yield sheet, header, (list(r) for r in rows if not is_empty_row(r))
    finally:
        wb.close()


def open_text(source, encoding):
    encoding = encoding or "utf-8-sig"

    if isinstance(source, (str, Path)):
        return open(source, "r", encoding=encoding, newline="")

    return io.TextIOWrapper(source, encoding=encoding, newline="")


def iter_csv_tables(source, delimiter, encoding):
    delimiter = delimiter or ","
    if delimiter == "\\t":
        delimiter = "\t"

    with open_text(source, encoding) as f:
        reader = csv.reader(f, delimiter=delimiter)

        header = None
        for row in reader:
            if not is_empty_row(row):
                header = row
                break

        if header is None:
            return

        yield None, header, (row for row in reader if not is_empty_row(row))


def iter_tables(source, name, file_format, source_data):
    check_extension(name, file_format)

    if file_format == "excel":
        return iter_excel_tables(source, name, source_data.get("sheet"), source_data.get("range"))

    return iter_csv_tables(source, source_data.get("delimiter"), source_data.get("encoding"))


def table_label(name, sheet):
    return f"{name} [{sheet}]" if sheet else name


def column_indexes(header, columns, label):
    positions = {}
    for i, h in enumerate(header):
        positions.setdefault(normalize_header(h), i)

    indexes = []
    missing = []

    for col in columns:
        idx = positions.get(normalize_header(col))
        if idx is None:
            missing.append(col)
        indexes.append(idx)

    if missing:
        raise ValueError(f"{label}: в заголовке нет колонок {', '.join(missing)}")

    return indexes


def to_copy_text_value(value):
    if value is None:
        return r"\N"

    if isinstance(value, str):
        if value == "":
            return r"\N"
        text = value
    elif isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, float) and value.is_integer():
        text = str(int(value))
    elif isinstance(value, datetime):
        text = value.isoformat(sep=" ")
    elif isinstance(value, (date, time)):
        text = value.isoformat()
    else:
        text = str(value)

    return (
        text
        .replace("\\", "\\\\")
        .replace("\t", "\\t")
        .replace("\n", "\\n")
        .replace("\r", "\\r")
    )


# ---------- превью для backend ----------

def list_sheets(source, name):
    from openpyxl import load_workbook

    check_extension(name, "excel")
    wb = load_workbook(source, read_only=True)

    try:
        return wb.sheetnames
    finally:
        wb.close()


def to_preview_value(value):
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, datetime):
        return value.isoformat(sep=" ")
    if isinstance(value, (date, time)):
        return value.isoformat()
    if isinstance(value, str) and value == "":
        return None
    return value


def preview(source, name, file_format, params, limit=100):
    """Первые строки файла так, как их прочитает поток.
    source — путь или file-like. Возвращает {columns, rows}."""
    for _sheet, header, table_rows in iter_tables(source, name, file_format, params):
        columns = [str(h).strip() if h is not None else "" for h in header]
        rows = []

        for row in table_rows:
            if len(rows) >= limit:
                break
            rows.append({
                col: to_preview_value(row[i] if i < len(row) else None)
                for i, col in enumerate(columns) if col
            })

        return {"columns": [c for c in columns if c], "rows": rows}

    raise ValueError(f"В файле {name} нет данных")


# ---------- контракт storage-модуля для flow_runner ----------

def open_source(parsed_flow):
    return None


def build_batches(parsed_flow, request_id, now):
    """Файлы берутся из stage/<stage_id>. Один файл = один батч."""
    mode = parsed_flow["mode"]
    source_data = parsed_flow["source_data"]
    file_format = get_file_format(source_data)

    if mode != "full":
        raise ValueError(f"Для файлового источника пока поддерживается только mode=full, получено: {mode}")

    stage_id = source_data.get("stage_id")

    if not stage_id:
        raise ValueError("В ноде-источнике не загружены файлы (нет stage_id)")

    files = list_stage_files(stage_id, file_format)

    if not files:
        raise ValueError(f"В стейдже {stage_id} нет файлов {file_format}")

    return [
        {
            "batch_id": i,
            "batch_cond": "1=1",
            "mode": "full",
            "source_file": name,
            "source_path": path,
        }
        for i, (path, name) in enumerate(files, start=1)
    ]


def extract_batch(parsed_flow, batch, source_resource, target_resource,
                  request_id, t_start, meta_info, now):
    source_data = parsed_flow["source_data"]
    file_format = get_file_format(source_data)

    columns = parse_columns(source_data.get("columns", ""))

    if not columns:
        raise ValueError("Для файлового источника нужно указать columns")

    path = batch["source_path"]
    name = batch["source_file"]

    buf = io.BytesIO()
    total = 0

    for sheet, header, rows in iter_tables(path, name, file_format, source_data):
        label = table_label(name, sheet)
        indexes = column_indexes(header, columns, label)
        count = 0

        for row in rows:
            values = [row[i] if i < len(row) else None for i in indexes]
            values.append(request_id)
            values.append(batch["batch_id"])

            line = "\t".join(to_copy_text_value(v) for v in values) + "\n"
            buf.write(line.encode("utf-8"))
            count += 1

        print(f"{label}: {count} rows")
        total += count

    if not total:
        buf.close()
        return None

    buf.seek(0)
    return buf
