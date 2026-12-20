#!/usr/bin/ucode
// SPDX-License-Identifier: GPL-2.0-only
import { cursor } from 'uci';
import * as loop from 'uloop';
import * as fs from 'fs';
import { devices, snapshot, command, netdev, netdev_state } from 'mii_mux.control';
import { config, decide } from 'mii_mux.policy';
import { observe } from 'mii_mux.history';

let state = {}, errors = {}, saved_errors = '{}', netdevs = {};
function save_errors() {
	let data = sprintf('%J', errors);
	if (data == saved_errors) return;
	fs.mkdir('/var/run/mii-mux');
	if (fs.writefile('/var/run/mii-mux/errors.json', data) != null) saved_errors = data;
}
function error_once(d, msg) {
	if (errors[d] != msg) warn(`mii-muxd: ${d}: ${msg}\n`);
	errors[d] = msg;
}
// Record route and port events for every mux, configured or not.
function watch() {
	for (let d in devices()) {
		if (netdevs[d] == null) netdevs[d] = netdev(d);
		observe(d, snapshot(d), netdev_state(netdevs[d]));
	}
}
function tick() {
	try { watch(); } catch (e) { error_once('history', e.message); }
	let sections = {}, alive = {};
	cursor().foreach('mii_mux', 'mux', s => {
		sections[s.device] = sections[s.device] ? { duplicate: true } : s;
	});
	if (!length(keys(sections))) { state = {}; return; }
	for (let d in devices()) {
		let raw = sections[d];
		if (!raw) continue; // leave unconfigured devices at their existing policy
		try {
			if (raw.duplicate) die('Duplicate controller sections');
			let s = snapshot(d);
			if (!s) continue;
			let c = config(d, raw, s.ports), sig = sprintf('%J', c), now = clock(true)[0];
			if (c.mode == 'health' && !s.observations_supported) die('Health observations unavailable');
			let h = state[d];
			if (!h || h.signature != sig) state[d] = h = { signature: sig };
			alive[d] = true;
			if (now < (h.retry ?? 0)) continue;
			let next = decide(c, s, h, now);
			if (next != null && !command(d, next)) {
				state[d] = { signature: sig, retry: now + c.cooldown_s };
				die('Command failed; see kernel route/restore/activation errors');
			}
			delete errors[d];
		} catch (e) { error_once(d, e.message); }
	}
	for (let d in keys(state)) if (!alive[d]) delete state[d];
}
let timer;
function poll() {
	try { tick(); } catch (e) { error_once('service', e.message); }
	try { save_errors(); } catch (e) { }
	timer.set(1000);
}
loop.init(); timer = loop.timer(1, poll); loop.run();
