// Shared: a job posted by the UI test customer near the test provider,
// through the API as the customer app itself would — so it shows on her
// screens. Runs on this PC (not the emulator): 127.0.0.1 is the
// backend from skofy-backend/scripts/local_stack.py up.
const API = 'http://127.0.0.1:8200/v1';
const PHONE = '+12025550121';

function data(response) {
  if (!response.ok) throw new Error(`${response.status}: ${response.body}`);
  return json(response.body).data;
}
function send(token, payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { headers, body: JSON.stringify(payload) };
}

data(http.post(`${API}/auth/send-otp`, send(null, { phone: PHONE, role: 'customer', purpose: 'login' })));
const token = data(http.post(`${API}/auth/verify-otp`,
  send(null, { phone: PHONE, otp: '123456', role: 'customer', purpose: 'login' }))).tokens.access_token;
const skill = data(http.get(`${API}/skills`, { headers: { Authorization: `Bearer ${token}` } }))
  .find((s) => s.name === 'Leak Repair');
if (!skill) throw new Error('No "Leak Repair" skill: run local_stack.py up again.');

const title = `Leaking sink ${Date.now() % 100000}`;
const job = data(http.post(`${API}/jobs`, send(token, {
  title,
  description: 'Water drips from the pipe under the kitchen sink whenever the tap runs.',
  skill_ids: [skill.id],
  lat: 37.425, lng: -122.081,
  scheduled_at: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
  timezone: 'America/Los_Angeles',
})));
output.jobTitle = title;
output.jobId = job.id;
