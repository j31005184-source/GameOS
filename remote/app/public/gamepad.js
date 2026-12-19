/*
 * Gamepad bridge for the remote desktop.
 *
 * The runner has no virtual gamepad driver, so a controller on the viewer
 * is translated into the keyboard and mouse that a game on the runner
 * already understands: the left stick and d-pad move W A S D, the right
 * stick is relative mouse movement, the triggers are mouse buttons and the
 * face buttons map to common game keys. Polling runs on animation frames,
 * so it follows the display clock and never queues a stale stick position
 * behind the picture.
 */
const DEADZONE = 0.3;
const TRIGGER_ON = 0.35;
const TRIGGER_OFF = 0.2;
const AIM_SPEED = 860; // CSS pixels per second at full stick

const BUTTON_KEYS = [
	[0, "Space"],         // A — jump / fire
	[1, "ControlLeft"],   // B — crouch
	[2, "KeyR"],          // X — reload
	[3, "KeyE"],          // Y — interact
	[4, "KeyQ"],          // LB
	[5, "KeyF"],          // RB
	[8, "Tab"],           // Back / View
	[9, "Escape"],        // Start / Menu
	[10, "ShiftLeft"],    // L3 — sprint
	[11, "KeyC"]          // R3
];

export function bindGamepad({ input, peer, codeMap, settings, isActive }) {
	if (typeof navigator.getGamepads !== "function") {
		return { stop() {} };
	}

	const held = new Map(); // source → native key
	const mouse = new Map(); // mouse button → true
	const pressed = { up: false, down: false, left: false, right: false };

	let ltDown = false;
	let rtDown = false;
	let last = performance.now();
	let raf = 0;
	let wasActive = false;
	let wasReady = false;

	function setKey(source, name, down) {
		const key = codeMap[name];

		if (key === undefined) return;

		const previous = held.get(source);

		if (down) {
			if (previous === key) return;

			if (previous !== undefined) input.setVirtualKey(previous, source, false);

			held.set(source, key);
			input.setVirtualKey(key, source, true);
		} else if (previous !== undefined) {
			held.delete(source);
			input.setVirtualKey(previous, source, false);
		}
	}

	function setMouse(button, down) {
		if (down) {
			if (mouse.has(button)) return;

			mouse.set(button, true);

			if (peer.inputReady) {
				peer.sendPointerButton({ down: true, button, relative: true, x: 0, y: 0 });
			}
		} else {
			if (!mouse.has(button)) return;

			mouse.delete(button);

			if (peer.inputReady) {
				peer.sendPointerButton({ down: false, button, relative: true, x: 0, y: 0 });
			}
		}
	}

	function release() {
		for (const [source, key] of [...held]) {
			input.setVirtualKey(key, source, false);
		}

		held.clear();
		input.releaseVirtual?.("gp:");

		for (const button of [...mouse.keys()]) {
			if (peer.inputReady) {
				peer.sendPointerButton({ down: false, button, relative: true, x: 0, y: 0 });
			}
		}

		mouse.clear();

		pressed.up = false;
		pressed.down = false;
		pressed.left = false;
		pressed.right = false;
		ltDown = false;
		rtDown = false;
	}

	function axis(value, previous, negative) {
		const threshold = previous ? 0.22 : 0.34;

		return negative ? value < -threshold : value > threshold;
	}

	function frame(now) {
		raf = requestAnimationFrame(frame);

		const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));

		last = now;

		const active = Boolean(settings.gamepad) && isActive() && document.hasFocus();

		let pad = null;

		if (active) {
			for (const candidate of navigator.getGamepads()) {
				if (candidate?.connected) {
					pad = candidate;
					break;
				}
			}
		}

		if (!active || !pad) {
			if (wasActive || held.size || mouse.size) release();

			wasActive = false;
			wasReady = false;

			return;
		}

		wasActive = true;

		/*
		 * The data channels can drop and reopen while a button is still
		 * held. Release what the old channels thought was down, then let
		 * this frame press it again if it still is: a key never sticks.
		 */
		const ready = peer.inputReady;

		if (ready && !wasReady) release();

		wasReady = ready;

		const ax = pad.axes[0] ?? 0;
		const ay = pad.axes[1] ?? 0;

		const up = axis(ay, pressed.up, true) || Boolean(pad.buttons[12]?.pressed);
		const down = axis(ay, pressed.down, false) || Boolean(pad.buttons[13]?.pressed);
		const left = axis(ax, pressed.left, true) || Boolean(pad.buttons[14]?.pressed);
		const right = axis(ax, pressed.right, false) || Boolean(pad.buttons[15]?.pressed);

		pressed.up = up;
		pressed.down = down;
		pressed.left = left;
		pressed.right = right;

		setKey("gp:up", "KeyW", up);
		setKey("gp:down", "KeyS", down);
		setKey("gp:left", "KeyA", left);
		setKey("gp:right", "KeyD", right);

		for (const [index, name] of BUTTON_KEYS) {
			setKey(`gp:button-${index}`, name, Boolean(pad.buttons[index]?.pressed));
		}

		// A trigger is analog; these thresholds keep it from flickering at
		// the edge of a press.
		const rt = pad.buttons[7]?.value ?? (pad.buttons[7]?.pressed ? 1 : 0);
		const lt = pad.buttons[6]?.value ?? (pad.buttons[6]?.pressed ? 1 : 0);

		rtDown = rt > (rtDown ? TRIGGER_OFF : TRIGGER_ON);
		ltDown = lt > (ltDown ? TRIGGER_OFF : TRIGGER_ON);

		setMouse(0, rtDown);
		setMouse(2, ltDown);

		if (!peer.inputReady) return;

		const rx = pad.axes[2] ?? 0;
		const ry = pad.axes[3] ?? 0;
		const magnitude = Math.hypot(rx, ry);

		if (magnitude > DEADZONE) {
			const scale = (magnitude - DEADZONE) / (1 - DEADZONE);
			const sensitivity = Number(settings.sensitivity) > 0 ? Number(settings.sensitivity) : 1;
			const dx = Math.round((rx / magnitude) * scale * AIM_SPEED * sensitivity * dt);
			const dy = Math.round((ry / magnitude) * scale * AIM_SPEED * sensitivity * dt);

			if (dx || dy) peer.sendPointerMove({ relative: true, x: dx, y: dy });
		}
	}

	raf = requestAnimationFrame(frame);

	return {
		stop() {
			cancelAnimationFrame(raf);
			release();
		}
	};
}
