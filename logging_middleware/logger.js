const VALID_STACKS = ["backend", "frontend"];
const VALID_LEVELS = ["debug", "info", "warn", "error", "fatal"];
const BACKEND_PACKAGES = ["cache", "controller", "cron_job", "db", "domain", "handler", "repository", "route", "service"];
const FRONTEND_PACKAGES = ["api", "component", "hook", "page", "state", "style"];
const SHARED_PACKAGES = ["auth", "config", "middleware", "utils"];
const ALL_PACKAGES = [...BACKEND_PACKAGES, ...FRONTEND_PACKAGES, ...SHARED_PACKAGES];

const LOG_API = process.env.LOG_API || "http://20.207.122.201/evaluation-service/logs";

let _token = null;

function setToken(token) {
  _token = token;
}

async function Log(stack, level, pkg, message) {
  if (!VALID_STACKS.includes(stack)) {
    console.error(`[logger] invalid stack: "${stack}"`);
    return;
  }
  if (!VALID_LEVELS.includes(level)) {
    console.error(`[logger] invalid level: "${level}"`);
    return;
  }
  if (!ALL_PACKAGES.includes(pkg)) {
    console.error(`[logger] invalid package: "${pkg}"`);
    return;
  }

  const line = `[logger] ${level.toUpperCase()} [${pkg}] ${message}`;
  if (!_token) {
    console.log(`${line} (local-only)`);
    return;
  }

  const body = { stack, level, package: pkg, message };

  try {
    const res = await fetch(LOG_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${_token}`,
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error(`${line} - server rejected log (${res.status}):`, data);
      return;
    }

    console.log(`${line} → ${data.logID}`);
  } catch (err) {
    console.error(`${line} - failed to send log:`, err.message);
  }
}

module.exports = { Log, setToken };