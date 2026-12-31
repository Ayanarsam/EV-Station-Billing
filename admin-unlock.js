'use strict';
/* Face ID / fingerprint unlock. The last admin file: it also starts the portal. */
/* ---------- Face ID / fingerprint unlock ----------
   The owner PIN is locked with a key that only the phone's biometric sensor can release (WebAuthn PRF).
   Nothing readable is stored on the phone, and the PIN still works as before. */
const BIO_KEY = 'ev_bio';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
let bioOk = false;
const bioData = () => { try { return JSON.parse(localStorage.getItem(BIO_KEY)); } catch (e) { return null; } };
const bioClear = () => { try { localStorage.removeItem(BIO_KEY); } catch (e) {} };
async function bioProbe() {
  try { bioOk = !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext && crypto.subtle && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { bioOk = false; }
  paintBio();
}
function paintBio() {
  const on = !!bioData();
  $('btnBio').classList.toggle('hidden', !bioOk); $('btnBio').classList.toggle('on', on);
  $('btnBio').title = on ? 'Turn off Face ID or fingerprint unlock' : 'Turn on Face ID or fingerprint unlock';
  $('btnBio').querySelector('.lbl').textContent = on ? 'Unlock: on' : 'Unlock';
  $('btnBioLogin').classList.toggle('hidden', !(bioOk && on));
}
async function bioKey(id, salt) {
  const a = await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', timeout: 60000, extensions: { prf: { eval: { first: salt } } } } });
  const prf = a.getClientExtensionResults().prf;
  if (!prf || !prf.results || !prf.results.first) throw new Error('prf');
  return crypto.subtle.importKey('raw', prf.results.first, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function bioEnable() {
  const pin = sess.get('pin'); if (!pin) return;
  const cred = await navigator.credentials.create({ publicKey: { rp: { name: 'SONA CHANDI EV' }, user: { id: rnd(16), name: 'owner', displayName: 'Owner' }, challenge: rnd(32),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, timeout: 60000, extensions: { prf: {} } } });
  const ext = cred.getClientExtensionResults();
  if (!(ext.prf && ext.prf.enabled)) throw new Error('prf');
  const salt = rnd(32), iv = rnd(12), key = await bioKey(new Uint8Array(cred.rawId), salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(pin));
  localStorage.setItem(BIO_KEY, JSON.stringify({ id: b64(cred.rawId), salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
}
async function bioUnlock() {
  const d = bioData(); if (!d) return paintBio();
  const btn = $('btnBioLogin'); btn.disabled = true;
  try {
    const key = await bioKey(unb64(d.id), unb64(d.salt));
    const pin = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv) }, key, unb64(d.ct)));
    sess.set('pin', pin);
    const ok = await load();
    if (!ok && /PIN/i.test($('loginMsg').textContent)) { bioClear(); paintBio(); showLogin('The PIN has changed. Enter it once, then turn Face ID unlock on again.'); }
  } catch (e) {
    if (e && e.name === 'NotAllowedError') showLogin('Face ID or fingerprint was cancelled. You can try again or enter the PIN.');
    else { bioClear(); paintBio(); showLogin('Face ID unlock could not be used. Enter your PIN, then turn it on again.'); }
  } finally { btn.disabled = false; }
}
$('btnBioLogin').addEventListener('click', bioUnlock);
$('btnBio').addEventListener('click', async () => {
  if (bioData()) { bioClear(); paintBio(); toast('Face ID or fingerprint unlock turned off'); return; }
  try { await bioEnable(); paintBio(); toast('Face ID or fingerprint unlock is on'); }
  catch (e) { toast(e && e.name === 'NotAllowedError' ? 'Cancelled. Unlock was not turned on.' : 'This phone or browser cannot do Face ID unlock here.'); }
});
bioProbe();

showHead();
if (sess.get('pin')) load(); else showLogin();
