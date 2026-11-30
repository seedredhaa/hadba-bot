import {CATALOG_TABLE_SQL,CATALOG_GUARD_SQL} from './catalog-storage.js';
// Applied once by an owner-authorized migration, never by a public endpoint.
// A trigger makes deduplication, durable enqueue and the statistic one SQL atom.
export const COUNTER_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_fast_reply_count
AFTER INSERT ON outgoing WHEN NEW.fast_reply=1 AND NEW.button_id>0
BEGIN
 INSERT INTO reply_totals(button_id,total) VALUES(NEW.button_id,1)
 ON CONFLICT(button_id) DO UPDATE SET total=reply_totals.total+1;
END`;
export const EXTENSION_TEST_SQL=`
ALTER TABLE bot_state ADD COLUMN storage_format INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outgoing ADD COLUMN lane TEXT NOT NULL DEFAULT '';
ALTER TABLE outgoing ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outgoing ADD COLUMN button_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outgoing ADD COLUMN fast_reply INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outgoing ADD COLUMN menu_page INTEGER NOT NULL DEFAULT -1;
ALTER TABLE outgoing ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outgoing ADD COLUMN priority INTEGER NOT NULL DEFAULT 5;
ALTER TABLE outgoing ADD COLUMN render_dates INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outgoing ADD COLUMN sent_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hadaba_control ADD COLUMN scheduler_ready INTEGER NOT NULL DEFAULT 0;
CREATE TABLE reply_totals(button_id INTEGER PRIMARY KEY,total INTEGER NOT NULL DEFAULT 0);
CREATE TABLE send_lanes(id TEXT PRIMARY KEY,job_id TEXT NOT NULL DEFAULT '',tat INTEGER NOT NULL DEFAULT 0,lease_key TEXT,lease_until INTEGER NOT NULL DEFAULT 0,blocked_until INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX outgoing_lane_ready ON outgoing(status,lane,created_at,event_key,sequence);
CREATE INDEX outgoing_due ON outgoing(status,next_attempt,lease_until);
CREATE INDEX outgoing_user_window ON outgoing(lane,user_id,created_at);
CREATE INDEX outgoing_lane_sent ON outgoing(lane,sent_at);
CREATE INDEX outgoing_fast_pending ON outgoing(fast_reply,status,lane,created_at);
`+CATALOG_TABLE_SQL+';\n';

// A single dispatch reservation atomically owns chat + job + global rate slot.
// SQLite runs trigger statements within the statement's own transaction.
const CLAIM_BODY=`
 UPDATE outgoing SET lease_key=NEW.lease_key,lease_until=NEW.lease_until
 WHERE id=NEW.job_id AND status='pending';
 INSERT INTO send_lanes(id,tat,updated_at) VALUES('$global',NEW.updated_at+50,NEW.updated_at)
 ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,NEW.updated_at)+50,updated_at=NEW.updated_at;
`;
export const DISPATCH_INSERT_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_dispatch_insert
 AFTER INSERT ON send_lanes WHEN NEW.job_id<>'' AND NEW.lease_key IS NOT NULL
 BEGIN ${CLAIM_BODY} END`;
export const DISPATCH_UPDATE_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_dispatch_update
 AFTER UPDATE ON send_lanes WHEN NEW.job_id<>'' AND NEW.lease_key IS NOT NULL AND (OLD.lease_key IS NULL OR OLD.lease_key<>NEW.lease_key)
 BEGIN ${CLAIM_BODY} END`;
export const DISPATCH_RELEASE_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_dispatch_release
 AFTER UPDATE ON outgoing WHEN OLD.lane<>'' AND OLD.lease_key IS NOT NULL AND NEW.lease_key IS NULL
 BEGIN
  UPDATE send_lanes SET lease_key=NULL,lease_until=0,blocked_until=MAX(blocked_until,NEW.next_attempt)
  WHERE id=OLD.lane AND lease_key=OLD.lease_key;
 END`;
// Public answers own their own job lease. Four brief independent answers may
// overlap; the shared chat/global budgets still change in the same SQL atom.
const FAST_BUDGET_BODY=`
 INSERT INTO send_lanes(id,tat,updated_at)
 SELECT NEW.lane,NEW.lease_until-25000+1100,NEW.lease_until-25000
 WHERE NEW.lease_key IS NOT NULL AND NEW.lease_until>0
 ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,excluded.updated_at)+1100,updated_at=excluded.updated_at;
 INSERT INTO send_lanes(id,tat,updated_at)
 SELECT '$global',NEW.lease_until-25000+50,NEW.lease_until-25000
 WHERE NEW.lease_key IS NOT NULL AND NEW.lease_until>0
 ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,excluded.updated_at)+50,updated_at=excluded.updated_at;
`;
export const FAST_DISPATCH_INSERT_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_fast_dispatch_insert
 AFTER INSERT ON outgoing WHEN NEW.fast_reply=1 AND NEW.button_id>0 AND NEW.lease_key IS NOT NULL AND NEW.lease_until>0
 BEGIN
  UPDATE outgoing SET status='expired',lease_key=NULL,lease_until=0
  WHERE lane=NEW.lane AND status='pending' AND expires_at>0 AND expires_at<NEW.created_at AND lease_until<NEW.created_at;
 ${FAST_BUDGET_BODY} END`;
export const FAST_DISPATCH_UPDATE_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_fast_dispatch_update
 AFTER UPDATE ON outgoing WHEN NEW.fast_reply=1 AND NEW.button_id>0 AND
 ((NEW.lease_key IS NOT NULL AND (OLD.lease_key IS NULL OR OLD.lease_key<>NEW.lease_key)) OR
  (OLD.lease_key IS NOT NULL AND NEW.lease_key IS NULL))
 BEGIN ${FAST_BUDGET_BODY}
  UPDATE send_lanes SET blocked_until=MAX(blocked_until,NEW.next_attempt)
  WHERE id=OLD.lane AND OLD.lease_key IS NOT NULL AND NEW.lease_key IS NULL AND NEW.status='pending';
 END`;
// Additive album-only budget reservations; the existing six triggers remain intact.
// Every album file consumes a Telegram message slot, not one slot per API call.
const ALBUM_EXTRA_BODY=`
 INSERT INTO send_lanes(id,tat,updated_at)
 VALUES(NEW.lane,NEW.lease_until-25000+(json_array_length(NEW.payload,'$.media')-1)*CASE WHEN NEW.fast_reply=1 AND NEW.button_id>0 THEN 1100 WHEN NEW.lane LIKE 'chat:-%' THEN 1100 ELSE 1100 END,NEW.lease_until-25000)
 ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,excluded.updated_at)+(json_array_length(NEW.payload,'$.media')-1)*CASE WHEN NEW.fast_reply=1 AND NEW.button_id>0 THEN 1100 WHEN NEW.lane LIKE 'chat:-%' THEN 1100 ELSE 1100 END,updated_at=excluded.updated_at;
 INSERT INTO send_lanes(id,tat,updated_at)
 VALUES('$global',NEW.lease_until-25000+(json_array_length(NEW.payload,'$.media')-1)*50,NEW.lease_until-25000)
 ON CONFLICT(id) DO UPDATE SET tat=MAX(send_lanes.tat,excluded.updated_at)+(json_array_length(NEW.payload,'$.media')-1)*50,updated_at=excluded.updated_at;
`;
export const ALBUM_INSERT_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_album_dispatch_insert
 AFTER INSERT ON outgoing WHEN NEW.method='sendMediaGroup' AND NEW.lease_key IS NOT NULL AND NEW.lease_until>0
 BEGIN ${ALBUM_EXTRA_BODY} END`;
export const ALBUM_UPDATE_TRIGGER=`CREATE TRIGGER IF NOT EXISTS hadaba_album_dispatch_update
 AFTER UPDATE ON outgoing WHEN NEW.method='sendMediaGroup' AND NEW.lease_key IS NOT NULL AND NEW.lease_until>0 AND (OLD.lease_key IS NULL OR OLD.lease_key<>NEW.lease_key)
 BEGIN ${ALBUM_EXTRA_BODY} END`;
export const ALBUM_TRIGGERS=[ALBUM_INSERT_TRIGGER,ALBUM_UPDATE_TRIGGER];
export const STORAGE_TRIGGERS=[COUNTER_TRIGGER,DISPATCH_INSERT_TRIGGER,DISPATCH_UPDATE_TRIGGER,DISPATCH_RELEASE_TRIGGER,FAST_DISPATCH_INSERT_TRIGGER,FAST_DISPATCH_UPDATE_TRIGGER,...ALBUM_TRIGGERS,CATALOG_GUARD_SQL];

// force-deploy-1793395926361
