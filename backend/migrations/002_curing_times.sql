-- Variant A: Curing time (hours required after lower layer approval before next layer RFI can be submitted)
CREATE TABLE curing_times (
  layer_id INT PRIMARY KEY REFERENCES layers(id) ON DELETE CASCADE,
  hours INT NOT NULL DEFAULT 0 CHECK (hours >= 0)
);
