import {table,integer,text,index} from 'sdk/db';

export const botState=table('bot_state',{
  id:integer('id').primaryKey(),version:integer('version').notNull().default(0),
  data:text('data').notNull(),commitKey:text('commit_key').notNull().default(''),
  pendingCommit:text('pending_commit').notNull().default(''),
  storageFormat:integer('storage_format').notNull().default(0),
});
export const processedEvents=table('processed_events',{
  eventKey:text('event_key').primaryKey(),createdAt:integer('created_at').notNull(),
});
export const outgoing=table('outgoing',{
  id:text('id').primaryKey(),eventKey:text('event_key').notNull(),sequence:integer('sequence').notNull(),
  method:text('method').notNull(),payload:text('payload').notNull(),
  status:text('status').notNull().default('pending'),attempts:integer('attempts').notNull().default(0),
  nextAttempt:integer('next_attempt').notNull().default(0),leaseUntil:integer('lease_until').notNull().default(0),
  leaseKey:text('lease_key'),createdAt:integer('created_at').notNull(),
  lane:text('lane').notNull().default(''),userId:integer('user_id').notNull().default(0),
  buttonId:integer('button_id').notNull().default(0),fastReply:integer('fast_reply').notNull().default(0),
  menuPage:integer('menu_page').notNull().default(-1),expiresAt:integer('expires_at').notNull().default(0),
  priority:integer('priority').notNull().default(5),renderDates:integer('render_dates').notNull().default(0),
  sentAt:integer('sent_at').notNull().default(0),
},t=>({event:index('outgoing_event').on(t.eventKey,t.status,t.sequence),
  lane:index('outgoing_lane_ready').on(t.status,t.lane,t.createdAt,t.eventKey,t.sequence),
  due:index('outgoing_due').on(t.status,t.nextAttempt,t.leaseUntil),
  user:index('outgoing_user_window').on(t.lane,t.userId,t.createdAt),
  sent:index('outgoing_lane_sent').on(t.lane,t.sentAt),
  fastPending:index('outgoing_fast_pending').on(t.fastReply,t.status,t.lane,t.createdAt)}));
export const snapshots=table('snapshots',{
  id:text('id').primaryKey(),data:text('data').notNull(),createdAt:integer('created_at').notNull(),
});
export const hadabaControl=table('hadaba_control',{
  id:integer('id').primaryKey(),ready:integer('ready').notNull().default(0),
  manifest:text('manifest').notNull(),createdAt:integer('created_at').notNull(),
  schedulerReady:integer('scheduler_ready').notNull().default(0),
});
export const replyTotals=table('reply_totals',{
  buttonId:integer('button_id').primaryKey(),total:integer('total').notNull().default(0),
});
export const sendLanes=table('send_lanes',{
  id:text('id').primaryKey(),jobId:text('job_id').notNull().default(''),tat:integer('tat').notNull().default(0),
  leaseKey:text('lease_key'),leaseUntil:integer('lease_until').notNull().default(0),
  blockedUntil:integer('blocked_until').notNull().default(0),updatedAt:integer('updated_at').notNull().default(0),
});
export const scopeCatalogs=table('scope_catalogs',{
  id:text('id').primaryKey(),scope:text('scope').notNull(),data:text('data').notNull(),
  createdAt:integer('created_at').notNull(),
});

export const chatMessages=table('chat_messages',{
  chatId:integer('chat_id').notNull(),messageId:integer('message_id').notNull(),sentAt:integer('sent_at').notNull(),
},t=>({chatMessage:index('chat_messages_chat_message').on(t.chatId,t.messageId)}));
