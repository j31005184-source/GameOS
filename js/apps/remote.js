// Remote Desktop: the optional companion to the local games. A GitHub Actions
// runner (or a PC on your own network) boots a desktop and streams it over
// WebRTC; this app keeps the session link and opens it. Nothing streams until
// you open a session — GameOS stays local by default.
import { get, patch, subscribe } from '../core/store.js';
import { sfx } from '../core/audio.js';

const REPO = 'j31005184-source/GameOS';
const WORKFLOW_URL = `https://github.com/${REPO}/actions/workflows/remote-desktop.yml`;

function normalise(value) {
	const raw = String(value ?? '').trim();
	if (!raw) return '';
	const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
	try {
		const url = new URL(candidate);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
		return url.href;
	} catch {
		return '';
	}
}

export function mount(container, api) {
	container.innerHTML = `<div class="app app-remote">
    <div class="app-scroll">
      <section class="remote-hero">
        <div class="eyebrow">REMOTE PLAY · WEBRTC</div>
        <h1>A PC desktop, streamed from a runner.</h1>
        <p>Start the <strong>GameOS Remote Desktop</strong> workflow on GitHub and a runner boots a Windows, Linux or macOS desktop, captures it and streams it to your browser with WebRTC. The picture follows the runner's display clock, with a gaming preset, frame-paced input, gamepad forwarding and a live FPS / latency strip. GameOS stays local until you open a session.</p>
        <div class="hero-chips">
          <span class="chip">WebRTC · no remote-viewer app</span>
          <span class="chip">60 / 120 / 240 fps presets</span>
          <span class="chip">Gamepad → keyboard + mouse</span>
          <span class="chip">GitHub Actions or self-hosted</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Open a session</span><span class="panel-meta" id="r-state" data-state="">No session</span></div>
        <div class="remote-open-row">
          <input id="r-url" class="text-input" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…trycloudflare.com" aria-label="Remote session link">
          <button class="btn" id="r-paste" type="button">Paste</button>
        </div>
        <div class="remote-actions">
          <a class="btn primary" id="r-open-new" href="#" target="_blank" rel="noopener">Open in a new tab</a>
          <a class="btn" id="r-open-here" href="#">Open here</a>
          <button class="btn" id="r-copy" type="button">Copy link</button>
          <button class="btn" id="r-forget" type="button">Forget</button>
        </div>
        <p class="field-help">Paste the link printed on the workflow run page, in the run summary, or next to <code>YOUR URL IS</code> in the job log. The session opens in its own tab so pointer lock, fullscreen and the on-screen keys can work. Sign in with the workflow username and password, then click <strong>Click to start</strong> for sound and control.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Start it on GitHub</span><span class="panel-meta">Actions → GameOS Remote Desktop</span></div>
        <ol class="remote-steps">
          <li><strong>Run the workflow.</strong> Open <a href="${WORKFLOW_URL}" target="_blank" rel="noopener">Actions → GameOS Remote Desktop</a>, choose Windows, Ubuntu or macOS, pick a picture preset and a username/password, then <em>Run workflow</em>.</li>
          <li><strong>Wait for the link.</strong> It appears as the deployment link on the run page, in the run summary, and as <code>YOUR URL IS</code> in the job log (the first tunnel usually takes a few seconds to a minute).</li>
          <li><strong>Open it and take control.</strong> Sign in, click <strong>Click to start</strong>, then use the mouse, keyboard, touch Keys bar or a gamepad. On macOS, Screen Recording and Accessibility are needed; Windows and Ubuntu need no permission click.</li>
        </ol>
        <p class="field-help">A job runs for up to six hours. Closing the session tab does not stop the job; stop the workflow run when you are done. Public repositories are free; private repositories use Actions minutes.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Picture presets</span><span class="panel-meta">Switch live from the session Settings</span></div>
        <div class="remote-presets">
          <div><strong>gaming</strong><span>960×540 · 60 fps · steadiest default</span></div>
          <div><strong>high-refresh</strong><span>640×360 · 120 fps</span></div>
          <div><strong>ultra-refresh</strong><span>480×270 · 240 fps</span></div>
          <div><strong>low-latency</strong><span>1280×720 · 60 fps</span></div>
          <div><strong>balanced</strong><span>1600×900 · 60 fps</span></div>
          <div><strong>sharp</strong><span>1920×1080 · 30 fps</span></div>
        </div>
        <p class="field-help">A hosted runner has no GPU, so the encoder is software; the presets trade pixels for frames. Hosted Windows and macOS runners have a 60 Hz virtual display, so 120 and 240 fps pay off on a Linux runner (its virtual display has no vblank) or a self-hosted PC with a fast display. The workflow's <code>fps</code> input lifts the cap above a preset. <code>gaming</code> is the default and the safest for a smooth picture.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Run it on your own PC</span><span class="panel-meta">Self-hosted · no Actions minutes</span></div>
        <pre class="remote-code"><code>cd remote
npm install
npm start</code></pre>
        <p class="field-help">Open <code>http://localhost:8080</code> and sign in with <code>admin</code> / <code>admin</code> (<code>REMOTE_USER</code> and <code>REMOTE_PASS</code> change that). On Windows, start it from the session you are logged into, not as a service. On Linux use an X11 session (Xvfb, or Xorg with XTEST and XFIXES). On macOS allow Screen Recording and Accessibility.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Gaming controls</span><span class="panel-meta">After “Click to start”</span></div>
        <div class="remote-guide">
          <div><kbd>Mouse</kbd><span>move · click · wheel · scroll</span></div>
          <div><kbd>Keyboard</kbd><span>forwarded with repeats; the Keys bar on a phone has Esc, Tab, arrows, modifiers and F1–F12</span></div>
          <div><kbd>Gamepad</kbd><span>left stick / d-pad = W A S D · right stick = mouse look · RT = left click · LT = right click · A = Space · B = Ctrl · X = R · Y = E · LB = Q · RB = F · Start = Esc</span></div>
          <div><kbd>Esc</kbd><span>hold to release the mouse; click the picture to grab it again and go fullscreen</span></div>
        </div>
        <p class="field-help">The strip on the picture shows frames per second, bitrate, round-trip milliseconds, packet loss and resolution. <strong>Refresh picture</strong> asks for a fresh keyframe if the picture smears. The mouse sensitivity and the live preset are in the session's Settings.</p>
      </section>
    </div>
  </div>`;

	const $ = (sel) => container.querySelector(sel);
	const input = $('#r-url');
	const stateEl = $('#r-state');
	const openNew = $('#r-open-new');
	const openHere = $('#r-open-here');
	const copyBtn = $('#r-copy');
	const pasteBtn = $('#r-paste');
	const forgetBtn = $('#r-forget');

	let current = '';

	function sync(save = false) {
		const raw = input.value.trim();
		const url = normalise(raw);
		current = url;

		const ready = Boolean(url);
		for (const anchor of [openNew, openHere]) {
			anchor.href = ready ? url : '#';
			anchor.classList.toggle('disabled', !ready);
			anchor.setAttribute('aria-disabled', String(!ready));
		}

		copyBtn.disabled = !ready;
		forgetBtn.disabled = !raw;
		stateEl.dataset.state = ready ? 'ready' : '';
		stateEl.textContent = ready ? 'Session ready' : raw ? 'Needs a full https link' : 'No session';

		if (save) patch({ remoteUrl: raw });
	}

	function guard(event) {
		if (!current) {
			event.preventDefault();
			api.notify('Paste the session link first.');
			sfx.deny();
			return;
		}
		sfx.tap();
	}
	openNew.addEventListener('click', guard);
	openHere.addEventListener('click', guard);

	async function paste() {
		try {
			const text = await navigator.clipboard.readText();
			if (!text || !text.trim()) {
				api.notify('The clipboard is empty.');
				return;
			}
			input.value = text.trim();
			sync(true);
			api.notify('Session link pasted.');
			sfx.tap();
		} catch {
			input.focus();
			api.notify('Clipboard is blocked — paste into the field.');
		}
	}

	async function copy() {
		if (!current) {
			api.notify('Paste the session link first.');
			return;
		}
		try {
			await navigator.clipboard.writeText(current);
			api.notify('Session link copied.');
			sfx.point();
		} catch {
			input.focus();
			input.select();
			api.notify('Link selected — copy it from here.');
		}
	}

	function forget() {
		input.value = '';
		sync(true);
		api.notify('Saved session link cleared.');
		sfx.tap();
	}

	input.addEventListener('input', () => sync(false));
	input.addEventListener('change', () => sync(true));
	input.addEventListener('keydown', (event) => {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		sync(true);
		if (current) openNew.click();
		else {
			input.focus();
			api.notify('Paste the full session link first.');
		}
	});
	pasteBtn.addEventListener('click', paste);
	copyBtn.addEventListener('click', copy);
	forgetBtn.addEventListener('click', forget);

	const unsub = subscribe(() => {
		if (document.activeElement === input) return;
		const stored = get('remoteUrl') || '';
		if (stored !== input.value.trim()) {
			input.value = stored;
			sync(false);
		}
	});

	input.value = get('remoteUrl') || '';
	sync(false);

	return {
		destroy() {
			unsub();
		},
	};
}
