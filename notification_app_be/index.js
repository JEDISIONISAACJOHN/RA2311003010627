require("dotenv").config();
const { Log, setToken } = require("../logging_middleware/logger");
const http = require("http");

const PORT = process.env.PORT || 5000;
const AUTH_API = process.env.AUTH_API || "http://20.207.122.201/evaluation-service/auth";
const NOTIFICATIONS_API = process.env.NOTIFICATIONS_API || "http://20.207.122.201/evaluation-service/notifications";
const FALLBACK_NOTIFICATIONS = process.env.FALLBACK_NOTIFICATIONS !== "false";

const TYPE_WEIGHT = { Placement: 3, Result: 2, Event: 1 };
const FALLBACK_DATA = [
  { ID: "1", Type: "Placement", Message: "Advanced Micro Devices Inc. hiring", Timestamp: "2026-04-22T17:49:42" },
  { ID: "2", Type: "Result", Message: "mid-sem result released", Timestamp: "2026-04-22T17:50:54" },
  { ID: "3", Type: "Event", Message: "tech fest announced", Timestamp: "2026-04-22T17:50:06" },
  { ID: "4", Type: "Result", Message: "project review schedule", Timestamp: "2026-04-22T17:50:18" },
  { ID: "5", Type: "Placement", Message: "CSX corporation hiring", Timestamp: "2026-04-22T17:51:18" },
  { ID: "6", Type: "Event", Message: "farewell event update", Timestamp: "2026-04-22T17:51:06" },
];

const authPayload = {
  email: process.env.AUTH_EMAIL,
  name: process.env.AUTH_NAME,
  rollNo: process.env.AUTH_ROLLNO,
  accessCode: process.env.AUTH_ACCESS_CODE,
  clientID: process.env.AUTH_CLIENT_ID,
  clientSecret: process.env.AUTH_CLIENT_SECRET,
};

let accessToken = process.env.ACCESS_TOKEN || null;
let lastAuthAttempt = 0;

if (process.env.LOG_API_TOKEN) {
  setToken(process.env.LOG_API_TOKEN);
} else if (accessToken) {
  setToken(accessToken);
}

async function getAuthToken() {
  if (!authPayload.email || !authPayload.name || !authPayload.rollNo || !authPayload.accessCode || !authPayload.clientID || !authPayload.clientSecret) {
    return null;
  }

  const response = await fetch(AUTH_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(authPayload),
  });

  const body = await response.text();
  if (!response.ok) {
    await Log("backend", "warn", "service", `auth request failed ${response.status}: ${body}`);
    return null;
  }

  try {
    const data = JSON.parse(body);
    return data.token || null;
  } catch (err) {
    await Log("backend", "warn", "service", `auth response parse failed: ${err.message}`);
    return null;
  }
}

async function ensureAccessToken() {
  if (accessToken) {
    return accessToken;
  }

  const now = Date.now();
  if (now - lastAuthAttempt < 60_000) {
    return accessToken;
  }

  lastAuthAttempt = now;
  accessToken = await getAuthToken();
  if (accessToken) {
    setToken(accessToken);
    await Log("backend", "info", "service", "received access token from auth service");
  }
  return accessToken;
}

function withQuery(url, params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) {
      query.set(key, value);
    }
  });
  return query.toString() ? `${url}?${query.toString()}` : url;
}

async function fetchNotifications(limit, page, notification_type) {
  await Log("backend", "info", "service", "fetching notifications from test server");

  const token = await ensureAccessToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const url = withQuery(NOTIFICATIONS_API, { limit, page, notification_type });

  const response = await fetch(url, { headers });
  const text = await response.text();

  if (!response.ok) {
    await Log("backend", "warn", "service", `notifications API returned ${response.status}: ${text}`);
    if (FALLBACK_NOTIFICATIONS) {
      await Log("backend", "warn", "service", "using fallback notifications due to upstream failure");
      return FALLBACK_DATA;
    }
    if ((response.status === 401 || response.status === 403) && !accessToken) {
      throw new Error("missing access token for notifications API");
    }
    throw new Error(`upstream API error: ${response.status}`);
  }

  const data = JSON.parse(text || "{}");
  await Log("backend", "info", "service", `fetched ${data.notifications?.length ?? 0} notifications`);
  return data.notifications || [];
}

function scoreNotification(n) {
  const weight = TYPE_WEIGHT[n.Type] ?? 0;
  const timestamp = new Date(n.Timestamp).getTime();
  return weight * 1e13 + timestamp;
}

function getTopN(notifications, n = 10) {
  return [...notifications].sort((a, b) => scoreNotification(b) - scoreNotification(a)).slice(0, n);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  await Log("backend", "info", "handler", `incoming request: ${req.method} ${url.pathname}`);

  try {
    if (url.pathname === "/notifications" && req.method === "GET") {
      const notifications = await fetchNotifications(
        url.searchParams.get("limit"),
        url.searchParams.get("page"),
        url.searchParams.get("notification_type")
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ notifications }));
      return;
    }

    if (url.pathname === "/notifications/priority" && req.method === "GET") {
      const n = parseInt(url.searchParams.get("n") || "10", 10);
      if (isNaN(n) || n < 1) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "n must be a positive integer" }));
        return;
      }
      const all = await fetchNotifications();
      const top = getTopN(all, n);
      await Log("backend", "info", "handler", `returning top ${top.length} priority notifications`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ notifications: top, total: top.length }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  } catch (err) {
    await Log("backend", "error", "handler", `unhandled error: ${err.message}`);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "internal server error", message: err.message }));
  }
});

server.listen(PORT, () => {
  Log("backend", "info", "config", `notification server running on port ${PORT}`);
  console.log(`server up at http://localhost:${PORT}`);
});