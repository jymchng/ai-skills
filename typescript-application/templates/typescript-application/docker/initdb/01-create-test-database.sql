-- Runs once, when the data volume is first created. The integration suite truncates its
-- tables, so it gets a database of its own and can never touch development data.
CREATE DATABASE app_test OWNER app;
