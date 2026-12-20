// SPDX-License-Identifier: GPL-2.0-only
import { cursor } from 'uci';
import * as fs from 'fs';
import { devices, snapshot, netdev, sfp_device, netdev_state } from 'mii_mux.control';
import { config, defaults } from 'mii_mux.policy';
import { read as history, label } from 'mii_mux.history';

function sfp_state(dev) {
	if (dev == null) return null;
	let raw = fs.readfile('/sys/kernel/debug/' + dev + '/state');
	if (raw == null) return null;
	let st = {};
	for (let line in split(trim(raw), '\n')) {
		let m = match(line, /^([^:]+):\s*(.*)$/);
		if (m) st[m[1]] = m[2];
	}
	return {
		module: st['Module state'], device: st['Device state'], main: st['Main state'],
		present: st.moddef0 != null ? st.moddef0 == '1' : null,
		los: st.rx_los != null ? st.rx_los == '1' : null,
		tx_fault: st.tx_fault != null ? st.tx_fault == '1' : null,
		tx_disable: st.tx_disable != null ? st.tx_disable == '1' : null
	};
}

function num(v, unit) {
	let m = match(v ?? '', regexp('(-?[0-9]+(\\.[0-9]+)?) ' + unit));
	return m ? +m[1] : null;
}

// Identity and digital diagnostics of the module, from its EEPROM.
function sfp_module(nd) {
	if (nd == null || !match(nd, /^[A-Za-z0-9_.:@-]+$/)) return null;
	let h = fs.popen('ethtool -m ' + nd + ' 2>/dev/null', 'r');
	if (!h) return null;
	let raw = h.read('all');
	h.close();
	let f = {}, types = [];
	for (let line in split(raw ?? '', '\n')) {
		let m = match(line, /^[[:space:]]*([^:]*[^:[:space:]])[[:space:]]*:[[:space:]]*(.*)$/);
		if (!m) continue;
		if (m[1] == 'Transceiver type') push(types, m[2]);
		else if (f[m[1]] == null) f[m[1]] = m[2];
	}
	if (!f['Vendor name'] && !f['Identifier']) return null;
	return {
		vendor: f['Vendor name'], part: f['Vendor PN'], revision: f['Vendor rev'],
		serial: f['Vendor SN'], date: f['Date code'], connector: f['Connector'],
		transceiver: types, rate: f['BR, Nominal'] ?? f['BR Nominal'],
		wavelength: f['Laser wavelength'],
		ddm: f['Optical diagnostics support'] == 'Yes',
		temperature: num(f['Module temperature'], 'degrees C'),
		voltage: num(f['Module voltage'], 'V'),
		bias: num(f['Laser bias current'], 'mA'),
		tx_power: num(f['Laser output power'], 'dBm'),
		rx_power: num(f['Receiver signal average optical power'], 'dBm'),
		// Thresholds programmed in the module itself (they depend on its optics)
		rx_alarm: [ num(f['Laser rx power low alarm threshold'], 'dBm'), num(f['Laser rx power high alarm threshold'], 'dBm') ],
		rx_warn: [ num(f['Laser rx power low warning threshold'], 'dBm'), num(f['Laser rx power high warning threshold'], 'dBm') ],
		tx_alarm: [ num(f['Laser output power low alarm threshold'], 'dBm'), num(f['Laser output power high alarm threshold'], 'dBm') ],
		tx_warn: [ num(f['Laser output power low warning threshold'], 'dBm'), num(f['Laser output power high warning threshold'], 'dBm') ],
		temp_alarm: [ num(f['Module temperature low alarm threshold'], 'degrees C'), num(f['Module temperature high alarm threshold'], 'degrees C') ]
	};
}

function daemon_errors() {
	let e = json(fs.readfile('/var/run/mii-mux/errors.json') ?? '{}');
	return type(e) == 'object' ? e : {};
}

function details(d, s) {
	let nd = netdev(d), sdev = sfp_device(d), st = sfp_state(sdev);
	let labels = {};
	for (let id in keys(s?.ports ?? {})) labels[id] = label(s.ports, id);
	return {
		netdev: netdev_state(nd), labels,
		sfp: sdev == null ? null : { device: sdev, state: st,
			module: st?.present === false ? null : sfp_module(nd) },
		history: history(d)
	};
}

return { 'mii-mux': {
	status: { call: function() {
		let configured = {}, u = cursor();
		u.foreach('mii_mux', 'mux', s => { configured[s.device] = s; });
		let errors = daemon_errors();
		return { devices: map(devices(), d => {
			let s = snapshot(d);
			return { device: d, status: s, config: configured[d] ?? {},
				daemon_error: errors[d], ...details(d, s) };
		}), defaults };
	} },
	apply: { args: { device: '', mode: '', ports: [], down_s: 0, clear_s: 0, stable_s: 0, timeout_s: 0, cooldown_s: 0, standby_trial_s: 0 },
		call: function(req) {
			try {
				let a = req.args;
				if (index(devices(), a.device) < 0) die('Unknown controller');
				let s = snapshot(a.device);
				if (!s) die('Controller busy');
				let c = config(a.device, a, s.ports);
				if (c.mode == 'health' && !s.observations_supported) die('Health observations unavailable');
				let u = cursor(), ids = [];
				u.foreach('mii_mux', 'mux', row => { if (row.device == a.device) push(ids, row['.name']); });
				if (length(ids) > 1) die('Duplicate controller sections');
				let sid = ids[0] ?? u.add('mii_mux', 'mux');
				if (!sid) die('Cannot create UCI section');
				for (let k,v in c) {
					if (k == 'ports' && !length(v)) { u.delete('mii_mux', sid, k); continue; }
					if (!u.set('mii_mux', sid, k, k == 'ports' ? v : '' + v)) die('Cannot stage ' + k);
				}
				if (!u.commit('mii_mux')) die('UCI commit failed');
				return { ok: true, message: 'Configuration saved for daemon reconciliation' };
			} catch (e) { return { ok: false, message: e.message }; }
		} }
} };
