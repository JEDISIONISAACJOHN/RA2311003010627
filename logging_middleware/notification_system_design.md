# Notification System Design

## Stage 1

### Problem

Users miss important notifications because everything shows up in one flat list sorted by time. A placement opportunity buried under ten "tech-fest" announcements is easy to scroll past.

### Approach

The priority inbox keeps the top `n` notifications visible at all times. Priority is a function of two things: type weight and recency.

**Type weights:**
| Type | Weight |
|-----------|--------|
| Placement | 3 |
| Result | 2 |
| Event | 1 |

**Scoring formula:**

score = type_weight * 10^13 + unix_timestamp_ms

Multiplying the weight by 10^13 makes it dominate over the timestamp, so a Placement always outranks a Result regardless of when it arrived. Within the same type, newer notifications win because the timestamp is the tiebreaker.

**Keeping the top 10 fresh:** The frontend polls `/notifications/priority?n=10` every 30 seconds. New notifications come in from the upstream API, get scored on the fly, and the top 10 updates automatically.

### API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/notifications` | All notifications, supports `limit`, `page`, `notification_type` |
| GET | `/notifications/priority?n=10` | Top n notifications by priority score |

---

## Stage 2

### UI Structure

Two pages:

**Priority Inbox (`/`)**
- Shows top `n` notifications (user picks n: 5, 10, 15, 20)
- Unread notifications show a colored left border
- Clicking a notification marks it read (stored in localStorage)
- Auto-refreshes every 30 seconds

**All Notifications (`/all`)**
- Full paginated list
- Filter by type: Event / Result / Placement
- Each item shows type badge, message, timestamp
- Read/unread state consistent with the inbox

### Component Breakdown

App
├── Navbar
├── PriorityInboxPage
│   ├── NSelector (choose n)
│   ├── NotificationCard (x n)
│   └── RefreshTimer
└── AllNotificationsPage
    ├── TypeFilterBar
    ├── NotificationCard (x page)
    └── Pagination

### Tech choices

- React + TypeScript
- Material UI for all styling
- React context handles the read/unread set
- Polling over websockets (simpler, fits the read-only nature of the API)