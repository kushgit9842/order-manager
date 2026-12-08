CREATE TABLE services (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price > 0),
  details TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  venue TEXT NOT NULL DEFAULT '',
  people INTEGER NOT NULL DEFAULT 1 CHECK(people > 0),
  notes TEXT NOT NULL DEFAULT '',
  service_id TEXT NOT NULL REFERENCES services(id),
  service_name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price > 0),
  status TEXT NOT NULL CHECK(status IN ('Confirmed','Completed','Cancelled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX bookings_schedule ON bookings(date,time,status);
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  amount INTEGER NOT NULL CHECK(amount > 0),
  method TEXT NOT NULL CHECK(method IN ('Online','Cash')),
  kind TEXT NOT NULL CHECK(kind IN ('Deposit','Final payment')),
  date TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  UNIQUE(booking_id,kind)
);
