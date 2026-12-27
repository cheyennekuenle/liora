// Stands in for the server and the passkey prompt on previews, so the steps can be seen without
// creating anything. Loaded only when the server says that accounts belong to another address.
const size = 33, eyes = [[2, 2], [2, size - 9], [size - 9, 2]];
const dark = (x, y) => { const eye = eyes.find(([a, b]) => x >= a - 1 && x <= a + 7 && y >= b - 1 && y <= b + 7); if (!eye) return (x * 7 + y * 13 + x * y) % 5 < 2; const d = Math.max(Math.abs(x - eye[0] - 3), Math.abs(y - eye[1] - 3)); return d === 3 || d < 2; };
let path = ""; for (let y = 2; y < size - 2; y++) for (let x = 2; x < size - 2; x++) if (dark(x, y)) path += `M${x} ${y}h1v1h-1z`;

const ANSWERS = {
  "join/begin": { sent: true }, "join/email": { options: {} }, "join/passkey/options": { options: {} },
  "join/passkey": { secret: "SAMPLEKEYNOTREALSAMPLEKEYNOTREAL", uri: "#", qr: { size, path } },
  "join/authenticator": { open: true }, "sign-in/options": { options: {} }, "sign-in/passkey": { next: "code" }, "sign-in/code": { open: true },
  status: { state: "open", email: "ondine@liora.example", membership: { state: "awaiting_approval", hasAccess: false } }
};
export const api = async (name) => (name === "sign-out" ? (location.reload(), { ok: false }) : { ok: true, status: 200, ...ANSWERS[name] });
export const createPasskey = async () => ({}), usePasskey = async () => ({});
