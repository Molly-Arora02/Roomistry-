CREATE TABLE profiles (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE swipes (actor TEXT NOT NULL, target TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('like','pass')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(actor,target));
--> statement-breakpoint
CREATE TABLE messages (id TEXT PRIMARY KEY, sender TEXT NOT NULL, recipient TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE household (actor TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('living','ended')), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(actor,target));
--> statement-breakpoint
CREATE TABLE reviews (actor TEXT NOT NULL, target TEXT NOT NULL, ratings TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(actor,target));
--> statement-breakpoint
CREATE TABLE vacancies (id TEXT PRIMARY KEY, owner TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE blocks (actor TEXT NOT NULL,target TEXT NOT NULL, PRIMARY KEY(actor,target));
--> statement-breakpoint
CREATE TABLE reports (id TEXT PRIMARY KEY,actor TEXT NOT NULL,target TEXT NOT NULL,reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE calls (id TEXT PRIMARY KEY, caller TEXT NOT NULL, callee TEXT NOT NULL, offer TEXT NOT NULL, answer TEXT, voice INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
