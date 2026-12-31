-- One place's own database. Every name, number and count in it is made up for the demo.
CREATE TABLE IF NOT EXISTS place (
    id text PRIMARY KEY,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('hospital', 'bank')),
    address text NOT NULL,
    phone text NOT NULL,
    beds integer
);
CREATE TABLE IF NOT EXISTS stock (
    blood_group text PRIMARY KEY CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    counted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE stock DROP COLUMN IF EXISTS units;  -- the count now comes from the bags
-- Every bag has its own expiry date: how long blood keeps depends on what is in the bag and the liquid it is stored in.
CREATE TABLE IF NOT EXISTS bag (
    number text PRIMARY KEY,
    blood_group text NOT NULL REFERENCES stock,
    expires_on date NOT NULL
);
-- Blood given or received. Each visitor's demo has its own moves, so one visitor cannot empty a bank for the next.
CREATE TABLE IF NOT EXISTS stock_move (
    request_id text PRIMARY KEY,
    visit text NOT NULL,
    blood_group text NOT NULL REFERENCES stock,
    units integer NOT NULL CHECK (units <> 0),
    moved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_move_visit ON stock_move (visit, blood_group);
CREATE TABLE IF NOT EXISTS staff (
    name text PRIMARY KEY,
    job text NOT NULL,
    on_duty boolean NOT NULL
);
CREATE TABLE IF NOT EXISTS equipment (
    name text PRIMARY KEY,
    total integer NOT NULL CHECK (total >= 0),
    free integer NOT NULL CHECK (free BETWEEN 0 AND total)
);
