// Shared: one call to the local UI backend (skofy-backend/scripts/local_stack.py
// up) as a UI test account, for a flow's checks — runs on this PC, not the
// emulator. Signing in here ends that account's session in the app (one
// device per role), so a flow calls it as the customer only at its very end.
//
//   - runScript:
//       file: shared/api.js
//       env: { ROLE: provider, METHOD: GET, PATH: "/jobs/${JOB_ID}/messages" }
//   then output.api holds the answer's data.
//   BODY (JSON text) sends a body.
const API = 'http://127.0.0.1:8200/v1';
const PHONES = { customer: '+12025550121', provider: '+12025550122' };

function data(response) {
  if (!response.ok) throw new Error(`${response.status}: ${response.body}`);
  return json(response.body).data;
}
function send(token, payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return payload === undefined ? { headers } : { headers, body: JSON.stringify(payload) };
}

const phone = PHONES[ROLE];
if (!phone) throw new Error(`ROLE must be customer or provider, not ${ROLE}`);
data(http.post(`${API}/auth/send-otp`, send(null, { phone, role: ROLE, purpose: 'login' })));
const token = data(http.post(`${API}/auth/verify-otp`,
  send(null, { phone, otp: '123456', role: ROLE, purpose: 'login' }))).tokens.access_token;
const body = typeof BODY === 'undefined' ? undefined : json(BODY);
const request = send(token, body);
if (METHOD === 'GET') output.api = data(http.get(`${API}${PATH}`, request));
else if (METHOD === 'POST') output.api = data(http.post(`${API}${PATH}`, request));
else throw new Error(`METHOD must be GET or POST, not ${METHOD}`);
