-- Начальные данные Belt: выполняется один раз при создании базы метаданных.

-- Подключение для файловых источников (CSV, Excel): файлы загружаются в стейдж из ноды.
INSERT INTO public.connections (name, config, connection_type)
VALUES ('File', '{}'::jsonb, 'file');
