-- The National Blood Register's own database: what each blood bank last told it. All made up for the demo.
CREATE TABLE IF NOT EXISTS report (
    visit text NOT NULL,  -- empty: what the banks reported this morning, the same for every visitor
    place text NOT NULL,
    blood_group text NOT NULL,
    units integer NOT NULL CHECK (units >= 0),
    reported_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (visit, place, blood_group)
);
