'use strict';
'require view';
'require rpc';
'require poll';
'require ui';
'require dom';

const status = rpc.declare({ object: 'mii-mux', method: 'status' });
const timing = ['down_s', 'clear_s', 'stable_s', 'timeout_s', 'cooldown_s', 'standby_trial_s'];
const apply = rpc.declare({ object: 'mii-mux', method: 'apply', params: ['device', 'mode', 'ports', ...timing] });

const SVGNS = 'http://www.w3.org/2000/svg';
const COLORS = { ok: '#3fb950', wait: '#d29922', error: '#f85149', idle: '#8b949e', off: '#6e7681' };

const timingInfo = {
	down_s: [_('Wait after the link drops'), _('How long the active port must stay without link before another port is tried.')],
	clear_s: [_('Standby port must be ready for'), _('How long a better port must show signal before switching back to it.')],
	stable_s: [_('Link must stay up for'), _('Time with link needed to confirm a switch.')],
	timeout_s: [_('Give up a trial switch after'), _('If the new port has no stable link by then, go back. Must be longer than the confirmation time.')],
	cooldown_s: [_('Pause between switches'), _('Minimum time between two automatic switches.')],
	standby_trial_s: [_('Blind trial of the preferred port every'), _('For ports whose state cannot be read while parked. Interrupts traffic. 0 disables it.')]
};

const modeInfo = {
	auto: [_('Automatic'), _('The kernel selects the preferred port as soon as it is available (for example the SFP port when a module is inserted), otherwise the other one.')],
	manual: [_('Manual'), _('Always use the chosen port, even without link.')],
	health: [_('Health check'), _('Use the ports in priority order: switch to the next one when the link is lost, and go back when a better port has a stable signal.')]
};

const errnos = {
	'-5': _('input/output error'), '-16': _('the interface is busy'), '-19': _('device missing'),
	'-22': _('invalid port, or SFP module not supported'), '-67': _('no port selected yet'),
	'-95': _('not supported'), '-100': _('the network interface is down'), '-110': _('timed out')
};

function errText(code) {
	return errnos[String(code)] || _('error %s').format(code);
}

function S(tag, attrs, children) {
	const el = document.createElementNS(SVGNS, tag);
	for (const k in attrs || {})
		if (attrs[k] != null) el.setAttribute(k, attrs[k]);
	for (const c of [].concat(children || []))
		if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
	return el;
}

function speedText(mbit) {
	if (!mbit) return null;
	return mbit >= 1000 ? '%s Gbit/s'.format(mbit / 1000) : '%d Mbit/s'.format(mbit);
}

function rateText(bps) {
	if (bps == null) return '–';
	if (bps >= 1e9) return '%.2f Gbit/s'.format(bps / 1e9);
	if (bps >= 1e6) return '%.2f Mbit/s'.format(bps / 1e6);
	if (bps >= 1e3) return '%.0f kbit/s'.format(bps / 1e3);
	return '%.0f bit/s'.format(bps);
}

function ago(t) {
	const s = Math.max(0, Math.floor(Date.now() / 1000 - t));
	if (s < 60) return _('%d s').format(s);
	if (s < 3600) return _('%d min').format(Math.floor(s / 60));
	if (s < 86400) return _('%d h %d min').format(Math.floor(s / 3600), Math.floor(s % 3600 / 60));
	return _('%d days').format(Math.floor(s / 86400));
}

function portLabel(d, id) {
	return (d.labels && d.labels[id]) || _('Port %s').format(id);
}

function sfpPortId(d) {
	const ports = (d.status && d.status.ports) || {};
	return Object.keys(ports).find(id => ports[id].kind === 'sfp');
}

function configuredMode(d) {
	return (d.config && d.config.mode) || (d.status && d.status.mode) || 'auto';
}

/* State of one port: what its dot and text say. */
function portState(d, id) {
	const s = d.status, p = s.ports[id], nd = d.netdev;
	const active = String(s.active) === id;
	if (p.kind === 'sfp') {
		const st = d.sfp && d.sfp.state;
		const present = st ? st.present : p.available;
		if (st && st.module === 'error')
			return { color: COLORS.error, text: _('Module error') };
		if (present === false)
			return { color: COLORS.off, text: _('No module') };
		if (!p.available)
			return nd && nd.admin_up ? { color: COLORS.error, text: _('Module not accepted') } :
				{ color: COLORS.idle, text: _('Module present') };
		if (st && st.tx_fault)
			return { color: COLORS.error, text: _('Transmitter fault') };
		if (p.los === 'asserted' || (st && st.los))
			return { color: COLORS.wait, text: _('No signal (LOS)') };
	}
	if (active) {
		if (nd && nd.carrier)
			return { color: COLORS.ok, text: speedText(nd.speed) || _('Link up') };
		return { color: COLORS.wait, text: _('Active, no link') };
	}
	if (!p.available)
		return { color: COLORS.off, text: _('Unavailable') };
	if (p.carrier === 'up')
		return { color: COLORS.idle, text: _('Parked, link ready') };
	return { color: COLORS.idle, text: _('Parked') };
}

function alerts(d) {
	const out = [], s = d.status, nd = d.netdev;
	if (!s) {
		out.push(['warning', _('The mux is switching or busy: the status will be updated shortly.')]);
		return out;
	}
	if (!nd)
		out.push(['notice', _('The network device using this mux was not found: link and traffic data are not available.')]);
	else if (!nd.admin_up)
		out.push(['danger', [
			_('The interface %s is down, so the mux does not select any port.').format(nd.name), ' ',
			_('Configure an interface on the %s device and bring it up.').format(nd.name), ' ',
			E('a', { href: L.url('admin/network/network') }, _('Go to Interfaces'))
		]]);
	for (const [key, what] of [['route_error', _('Switching the mux')], ['restore_error', _('Going back to the previous port')], ['activation_error', _('Activating the port')]])
		if (+s[key])
			out.push(['danger', _('%s failed: %s.').format(what, errText(s[key]))]);
	if (d.daemon_error)
		out.push(['warning', _('Policy service: %s').format(d.daemon_error)]);
	const sid = sfpPortId(d), st = d.sfp && d.sfp.state;
	if (sid != null && st) {
		const p = s.ports[sid];
		if (st.module === 'error')
			out.push(['danger', _('The SFP module reported an error during initialization. Reinsert it; see the system log for details.')]);
		else if (st.present && !p.available && nd && nd.admin_up)
			out.push(['danger', _('The SFP module is inserted but the kernel did not accept it (no interface mode in common). See the system log.')]);
		else if (st.present && (p.los === 'asserted' || st.los))
			out.push(['warning', _('The SFP module reports loss of signal (LOS): nothing is received on the line side. Check the fibre or cable and the far end; a PON stick may also not be registered yet.')]);
		if (st.present && st.tx_fault)
			out.push(['warning', _('The SFP module reports a transmitter fault.')]);
	}
	return out;
}

/* 1. Diagram: ports, the mux and the network device. */
function diagram(d, rate, onPick) {
	const s = d.status, ids = Object.keys(s.ports);
	const rowH = 76, H = Math.max(176, 24 + ids.length * rowH), cy = H / 2;
	const muxX = 300, muxW = 110, outX = muxX + muxW, ndX = 520, ndW = 200;
	const traffic = rate && (rate.rx + rate.tx);
	const dur = traffic ? Math.max(0.4, 2.5 - Math.log10(traffic) / 4) : 0;
	const g = [];
	const flowAttrs = cls => ({ 'class': cls, style: dur ? 'animation-duration:%.2fs'.format(dur) : null });

	ids.forEach((id, i) => {
		const p = s.ports[id], st = portState(d, id), y = 12 + i * rowH + (H - ids.length * rowH) / 2;
		const py = y + 28, inY = cy - (ids.length - 1) * 9 + i * 18;
		const active = String(s.active) === id;
		g.push(S('path', Object.assign({ d: 'M190 %d C 245 %d, 245 %d, %d %d'.format(py, py, inY, muxX, inY) },
			flowAttrs(active ? 'mm-line mm-active' + (dur ? ' mm-flow' : '') : 'mm-line'))));
		const icon = p.kind === 'sfp' ?
			S('g', {}, [S('rect', { x: 34, y: y + 16, width: 34, height: 24, rx: 3, 'class': 'mm-icon' }),
				...[0, 1, 2, 3].map(k => S('rect', { x: 68, y: y + 18 + k * 5.5, width: 6, height: 3, 'class': 'mm-pin' }))]) :
			S('g', {}, [S('path', { d: 'M34 %d h34 v18 h-8 v6 h-18 v-6 h-8 z'.format(y + 14), 'class': 'mm-icon' }),
				...[0, 1, 2, 3, 4, 5].map(k => S('rect', { x: 39 + k * 4.4, y: y + 17, width: 2.2, height: 6, 'class': 'mm-pin' }))]);
		const box = S('g', { 'class': 'mm-node', tabindex: 0 }, [
			S('rect', { x: 20, y, width: 170, height: 56, rx: 10, 'class': active ? 'mm-box mm-box-active' : 'mm-box' }),
			icon,
			S('text', { x: 86, y: y + 24, 'class': 'mm-title' }, portLabel(d, id)),
			S('text', { x: 86, y: y + 42, 'class': 'mm-sub' }, st.text),
			S('circle', { cx: 174, cy: y + 14, r: 5, fill: st.color })
		]);
		box.addEventListener('click', () => onPick(id));
		g.push(box);
		if (active)
			g.push(S('line', { x1: muxX + 12, y1: inY, x2: outX - 12, y2: cy, 'class': 'mm-lever' }));
		g.push(S('circle', { cx: muxX + 12, cy: inY, r: 3.5, 'class': active ? 'mm-contact mm-contact-on' : 'mm-contact' }));
	});

	const nd = d.netdev;
	const ndState = !nd ? { color: COLORS.off, text: _('not found') } :
		!nd.admin_up ? { color: COLORS.error, text: _('down') } :
		nd.carrier ? { color: COLORS.ok, text: speedText(nd.speed) || _('link up') } :
		{ color: COLORS.wait, text: _('no link') };
	const hasRoute = s.active >= 0;
	g.push(
		S('rect', { x: muxX, y: cy - 38, width: muxW, height: 76, rx: 12, 'class': 'mm-box mm-mux' }),
		S('text', { x: muxX + muxW / 2, y: cy - 46, 'class': 'mm-sub', 'text-anchor': 'middle' }, _('MII mux')),
		S('circle', { cx: outX - 12, cy, r: 3.5, 'class': hasRoute ? 'mm-contact mm-contact-on' : 'mm-contact' }),
		S('path', Object.assign({ d: 'M%d %d H%d'.format(outX - 12, cy, ndX) },
			flowAttrs(hasRoute && nd && nd.carrier ? 'mm-line mm-active' + (dur ? ' mm-flow' : '') : 'mm-line'))),
		S('rect', { x: ndX, y: cy - 34, width: ndW, height: 68, rx: 10, 'class': 'mm-box' }),
		S('text', { x: ndX + 16, y: cy - 8, 'class': 'mm-title' }, nd ? _('Router · %s').format(nd.name) : _('Router')),
		S('text', { x: ndX + 16, y: cy + 12, 'class': 'mm-sub' }, ndState.text),
		S('text', { x: ndX + 16, y: cy + 27, 'class': 'mm-sub' }, rate ? '↓ %s  ↑ %s'.format(rateText(rate.rx), rateText(rate.tx)) : ''),
		S('circle', { cx: ndX + ndW - 14, cy: cy - 20, r: 5, fill: ndState.color })
	);
	return E('div', { 'class': 'mm-diagram' }, S('svg', { viewBox: '0 0 740 %d'.format(H), role: 'img',
		'aria-label': _('Mux diagram') }, g));
}

function tile(label, value, sub, color) {
	return E('div', { 'class': 'mm-tile' }, [
		E('div', { 'class': 'mm-tile-label' }, label),
		E('div', { 'class': 'mm-tile-value' }, [color ? E('span', { 'class': 'mm-dot', style: 'background:' + color }) : '', value]),
		sub ? E('div', { 'class': 'mm-tile-sub' }, sub) : ''
	]);
}

/* 3. Link summary. */
function summary(d, rate, actions) {
	const s = d.status, nd = d.netdev, mode = configuredMode(d);
	const active = String(s.active);
	const since = (d.history || []).slice().reverse().find(e => e.kind === 'switch' && e.port === active);
	const tiles = [
		tile(_('Active port'), s.active >= 0 ? portLabel(d, active) : _('None'),
			s.active >= 0 ? portState(d, active).text : _('No port is selected'),
			s.active >= 0 ? portState(d, active).color : COLORS.error),
		tile(_('Link to the router'), nd && nd.carrier ? (speedText(nd.speed) || _('Up')) : _('No link'),
			nd ? [nd.carrier && nd.duplex ? _('%s duplex').format(nd.duplex) + ' · ' : '', _('device %s').format(nd.name)] : null, nd && nd.carrier ? COLORS.ok : COLORS.wait),
		tile(_('Traffic'), rate ? '↓ %s  ↑ %s'.format(rateText(rate.rx), rateText(rate.tx)) : '…', rate ? _('live, from the interface counters') : _('measuring')),
		tile(_('Active for'), s.active >= 0 && since ? ago(since.time) : '–', s.active < 0 ? null : since ? new Date(since.time * 1000).toLocaleString() : _('since before the last restart of the service')),
		tile(_('Mode'), modeInfo[mode] ? modeInfo[mode][0] : mode,
			mode === 'auto' ? _('the kernel chooses') : mode === 'manual' ? _('fixed port') : _('managed by the policy service'))
	];
	return E('div', {}, [E('div', { 'class': 'mm-tiles' }, tiles),
		mode !== 'auto' ? E('div', { 'class': 'mm-row' }, E('button', { 'class': 'btn cbi-button', click: actions.auto }, _('Back to automatic'))) : '']);
}

function kv(label, value) {
	return value == null || value === '' ? '' : E('div', { 'class': 'mm-kv' }, [E('span', {}, label), E('strong', {}, value)]);
}

function pair(r) {
	return Array.isArray(r) && r[0] != null && r[1] != null && r[0] < r[1] ? r : null;
}

/* A reading with the range programmed in the module EEPROM: the alarm
 * thresholds bound the bar, the warning ones (if any) the green zone.
 * Without thresholds the value is shown as is, without judging it: the
 * right range depends on the optics (PON, LR, SR, BiDi, ...). */
function meter(label, value, unit, alarm, warn, digits) {
	if (value == null) return '';
	const a = pair(alarm), w = pair(warn) || a;
	if (!a)
		return kv(label, value.toFixed(digits) + ' ' + unit);
	const min = Math.min(a[0], value), max = Math.max(a[1], value), span = (max - min) || 1;
	const pos = v => '%.1f%%'.format((v - min) / span * 100);
	const color = value < a[0] || value > a[1] ? COLORS.error : value < w[0] || value > w[1] ? COLORS.wait : COLORS.ok;
	return E('div', { 'class': 'mm-power' }, [
		E('div', { 'class': 'mm-kv' }, [E('span', {}, label), E('strong', {}, [E('span', { 'class': 'mm-dot', style: 'background:' + color }), value.toFixed(digits) + ' ' + unit])]),
		E('div', { 'class': 'mm-bar', title: _('Range from the module EEPROM: alarm %s…%s %s').format(a[0], a[1], unit) }, [
			E('div', { 'class': 'mm-bar-warn', style: 'left:%s;right:calc(100%% - %s)'.format(pos(a[0]), pos(a[1])) }),
			E('div', { 'class': 'mm-bar-good', style: 'left:%s;right:calc(100%% - %s)'.format(pos(w[0]), pos(w[1])) }),
			E('div', { 'class': 'mm-bar-mark', style: 'left:' + pos(value) })
		]),
		E('div', { 'class': 'mm-bar-scale' }, [E('span', { style: 'left:' + pos(a[0]) }, '%s'.format(a[0])), E('span', { style: 'left:' + pos(a[1]) }, '%s %s'.format(a[1], unit))])
	]);
}

/* 2. One card per port. */
function portCard(d, id, actions) {
	const s = d.status, p = s.ports[id], st = portState(d, id), nd = d.netdev;
	const active = String(s.active) === id, mode = configuredMode(d);
	const body = [];
	if (p.kind === 'sfp') {
		const m = d.sfp && d.sfp.module, ss = d.sfp && d.sfp.state;
		if (m) {
			body.push(kv(_('Module'), [m.vendor, m.part].filter(Boolean).join(' ')),
				kv(_('Serial number'), m.serial), kv(_('Revision / date'), [m.revision, m.date].filter(Boolean).join(' / ')),
				kv(_('Declared standard'), (m.transceiver || []).join(', ')),
				kv(_('Nominal rate'), m.rate), kv(_('Wavelength'), m.wavelength));
			if (active && nd && nd.carrier && nd.speed)
				body.push(kv(_('Interface mode'), nd.speed >= 2500 ? '2500base-X' : nd.speed >= 1000 ? '1000base-X' : speedText(nd.speed)));
			if (m.temperature != null || m.rx_power != null || m.tx_power != null) {
				body.push(E('div', { 'class': 'mm-sep' }, _('Diagnostics')),
					meter(_('Temperature'), m.temperature, '°C', m.temp_alarm, null, 1),
					kv(_('Voltage'), m.voltage != null ? '%.2f V'.format(m.voltage) : null),
					kv(_('Laser bias'), m.bias != null ? '%.1f mA'.format(m.bias) : null),
					meter(_('Receive power'), m.rx_power, 'dBm', m.rx_alarm, m.rx_warn, 1),
					meter(_('Transmit power'), m.tx_power, 'dBm', m.tx_alarm, m.tx_warn, 1),
					pair(m.rx_alarm) ? '' : E('p', { 'class': 'mm-note' }, _('The module does not declare its power thresholds: the right range depends on its optics.')));
			}
			else
				body.push(E('p', { 'class': 'mm-note' }, _('The module does not expose digital diagnostics to the router.')));
		}
		else if (ss && ss.present === false)
			body.push(E('p', { 'class': 'mm-note' }, _('Insert an SFP module to use this port.')));
		else
			body.push(E('p', { 'class': 'mm-note' }, _('Module data not available.')));
		if (ss)
			body.push(E('div', { 'class': 'mm-sep' }, _('Signals')),
				kv(_('Module state'), ss.module), kv(_('Loss of signal (LOS)'), ss.los == null ? null : ss.los ? _('asserted') : _('clear')),
				kv(_('Transmitter fault'), ss.tx_fault == null ? null : ss.tx_fault ? _('yes') : _('no')),
				kv(_('Transmitter'), ss.tx_disable == null ? null : ss.tx_disable ? _('off') : _('on')));
	}
	else {
		if (active)
			body.push(kv(_('Link'), nd && nd.carrier ? [speedText(nd.speed) || _('up'), nd.duplex ? ' · ' + _('%s duplex').format(nd.duplex) : ''] : _('no link')));
		else
			body.push(E('p', { 'class': 'mm-note' }, p.carrier === 'unknown' ?
				_('Parked: its link state cannot be read while another port is selected.') :
				_('Parked, link %s.').format(p.carrier)));
		body.push(kv(_('Copper link observed'), p.carrier !== 'unknown' ? p.carrier : null));
	}
	const use = !active && p.available ?
		E('button', { 'class': 'btn cbi-button cbi-button-action', click: () => actions.use(id) }, _('Use this port')) : '';
	return E('div', { 'class': 'mm-card' + (active ? ' mm-card-active' : ''), id: 'mm-card-%s-%s'.format(d.device, id) }, [
		E('div', { 'class': 'mm-card-head' }, [
			E('span', { 'class': 'mm-dot', style: 'background:' + st.color }),
			E('strong', {}, portLabel(d, id)),
			E('span', { 'class': 'mm-card-state' }, active ? _('active') + ' · ' + st.text : st.text),
			p.preferred ? E('span', { 'class': 'mm-badge' }, _('preferred')) : ''
		]),
		...body,
		use ? E('div', { 'class': 'mm-row' }, use) : ''
	]);
}

/* 6. Recent events. */
function history(d) {
	const list = (d.history || []).slice().reverse().slice(0, 20);
	const icon = { ok: COLORS.ok, warn: COLORS.wait, switch: '#58a6ff', info: COLORS.idle };
	return E('details', { 'class': 'mm-history', open: list.length ? '' : null }, [
		E('summary', {}, _('Recent events')),
		list.length ? E('ul', {}, list.map(e => E('li', {}, [
			E('span', { 'class': 'mm-dot', style: 'background:' + (icon[e.kind] || COLORS.idle) }),
			E('time', { title: new Date(e.time * 1000).toLocaleString() }, new Date(e.time * 1000).toLocaleTimeString()),
			' ', _(e.text)
		]))) : E('p', { 'class': 'mm-note' }, _('No events since the service started.'))
	]);
}

function rawStatus(d) {
	const s = d.status;
	const text = !s ? _('Controller not ready') : [
		'mode=%s commanded=%s active=%s'.format(s.mode, s.commanded, s.active),
		...Object.entries(s.ports).map(([id, p]) => '%s (%s): available=%s carrier=%s los=%s'.format(id, p.kind, p.available, p.carrier, p.los)),
		'errors (route / restore / activation): %s / %s / %s'.format(s.route_error, s.restore_error, s.activation_error)
	].join('\n');
	return E('details', { 'class': 'mm-raw' }, [E('summary', {}, _('Raw status')), E('pre', {}, text)]);
}

const css = `
.mm-panel { margin-bottom: 1.5em; }
.mm-diagram svg { width: 100%; max-width: 820px; height: auto; display: block; margin: .5em 0 1em; }
.mm-box { fill: rgba(127,127,127,.08); stroke: rgba(127,127,127,.45); stroke-width: 1.2; }
.mm-box-active { stroke: ${COLORS.ok}; stroke-width: 2; }
.mm-mux { fill: rgba(127,127,127,.12); }
.mm-node { cursor: pointer; }
.mm-node:hover .mm-box, .mm-node:focus .mm-box { fill: rgba(127,127,127,.16); }
.mm-title { fill: currentColor; font-weight: 600; font-size: 14px; }
.mm-sub { fill: currentColor; opacity: .7; font-size: 12px; }
.mm-icon { fill: none; stroke: currentColor; stroke-width: 1.4; opacity: .8; }
.mm-pin { fill: #d4a72c; }
.mm-line { fill: none; stroke: rgba(127,127,127,.4); stroke-width: 2; }
.mm-active { stroke: ${COLORS.ok}; stroke-width: 3; }
.mm-flow { stroke-dasharray: 8 6; animation: mm-flow 1s linear infinite; }
@keyframes mm-flow { to { stroke-dashoffset: -28; } }
.mm-lever { stroke: ${COLORS.ok}; stroke-width: 3; stroke-linecap: round; }
.mm-contact { fill: rgba(127,127,127,.6); }
.mm-contact-on { fill: ${COLORS.ok}; }
.mm-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: .75em; margin: .5em 0 1em; }
.mm-tile, .mm-card { border: 1px solid rgba(127,127,127,.3); border-radius: 10px; padding: .75em 1em; background: rgba(127,127,127,.05); }
.mm-tile-label { font-size: 85%; opacity: .75; }
.mm-tile-value { font-size: 130%; font-weight: 600; margin: .2em 0; }
.mm-tile-sub, .mm-note { font-size: 85%; opacity: .75; margin: .3em 0; }
.mm-dot { display: inline-block; width: .65em; height: .65em; border-radius: 50%; margin-right: .45em; vertical-align: middle; }
.mm-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: .75em; margin-bottom: 1em; align-items: start; }
.mm-card-active { border-color: ${COLORS.ok}; }
.mm-card-head { display: flex; align-items: center; gap: .5em; margin-bottom: .5em; flex-wrap: wrap; }
.mm-card-state { opacity: .75; font-size: 90%; }
.mm-badge { font-size: 75%; border: 1px solid rgba(127,127,127,.5); border-radius: 1em; padding: 0 .6em; }
.mm-kv { display: flex; justify-content: space-between; gap: 1em; padding: .15em 0; font-size: 92%; }
.mm-kv span { opacity: .75; }
.mm-sep { font-size: 80%; text-transform: uppercase; letter-spacing: .05em; opacity: .6; margin: .7em 0 .2em; }
.mm-power { margin: .3em 0 .6em; }
.mm-bar { position: relative; height: 8px; border-radius: 4px; background: rgba(248,81,73,.35); margin: .3em 0 0; }
.mm-bar-warn { position: absolute; top: 0; bottom: 0; background: rgba(210,153,34,.45); border-radius: 4px; }
.mm-bar-good { position: absolute; top: 0; bottom: 0; background: rgba(63,185,80,.6); border-radius: 4px; }
.mm-bar-mark { position: absolute; top: -4px; width: 4px; height: 16px; margin-left: -2px; border-radius: 2px; background: currentColor; }
.mm-bar-scale { position: relative; height: 1.2em; font-size: 75%; opacity: .7; }
.mm-bar-scale span { position: absolute; white-space: nowrap; }
.mm-bar-scale span:last-child { transform: translateX(-100%); }
.mm-row { margin-top: .6em; display: flex; gap: .5em; flex-wrap: wrap; }
.mm-alert { margin: .5em 0; }
.mm-history ul { list-style: none; margin: .5em 0; padding: 0; }
.mm-history li { padding: .2em 0; font-size: 92%; }
.mm-history time { opacity: .7; font-variant-numeric: tabular-nums; }
.mm-history summary, .mm-raw summary, .mm-advanced summary { cursor: pointer; font-weight: 600; margin: .5em 0; }
.mm-modes { display: flex; flex-wrap: wrap; gap: 0; margin: .5em 0; }
.mm-modes button { border-radius: 0; margin: 0; }
.mm-modes button:first-child { border-radius: 6px 0 0 6px; }
.mm-modes button:last-child { border-radius: 0 6px 6px 0; }
.mm-modes button.mm-on { font-weight: 700; box-shadow: inset 0 -3px 0 ${COLORS.ok}; }
.mm-order li { display: flex; align-items: center; gap: .5em; margin: .25em 0; }
.mm-field { display: grid; grid-template-columns: minmax(200px, 22em) 7em 1fr; gap: .2em .8em; align-items: center; margin: .35em 0; }
.mm-field input { width: 100%; }
.mm-field small { opacity: .7; }
@media (max-width: 700px) { .mm-field { grid-template-columns: 1fr 6em; } .mm-field small { grid-column: 1 / -1; } }
`;

return view.extend({
	load: function() {
		return status();
	},

	confirmSwitch: function(title, text) {
		return new Promise(resolve => {
			ui.showModal(title, [
				E('p', {}, text),
				E('p', {}, _('Traffic on this interface is interrupted for a few seconds while the port changes.')),
				E('div', { 'class': 'right' }, [
					E('button', { 'class': 'btn', click: () => { ui.hideModal(); resolve(false); } }, _('Cancel')), ' ',
					E('button', { 'class': 'btn cbi-button-action', click: () => { ui.hideModal(); resolve(true); } }, _('Continue'))
				])
			]);
		});
	},

	send: async function(ctx, mode, ports, values) {
		const t = timing.map(k => Number(values[k]));
		const r = await apply(ctx.d.device, mode, ports, ...t);
		ui.addNotification(null, E('p', {}, r.ok ? _('Settings saved: the service applies them within a few seconds.') : _('Not saved: %s').format(r.message)), r.ok ? 'info' : 'error');
		if (r.ok) {
			ctx.d.config = Object.assign({}, ctx.d.config, { mode, ports });
			timing.forEach((k, i) => ctx.d.config[k] = t[i]);
			ctx.refresh();
		}
		return r.ok;
	},

	values: function(ctx) {
		const v = {};
		for (const k of timing)
			v[k] = ctx.d.config[k] != null ? ctx.d.config[k] : ctx.defaults[k];
		return v;
	},

	/* 5. Mode, port choice and advanced timings. */
	renderControls: function(ctx) {
		const d = ctx.d, ids = Object.keys((d.status && d.status.ports) || {});
		const cfg = d.config || {};
		let mode = configuredMode(d);
		let manualPort = String([].concat(cfg.ports || [])[0] ?? (d.status ? d.status.commanded : ids[0]));
		let order = [].concat(cfg.ports || []).map(String).filter(id => ids.includes(id));
		for (const id of ids.slice().sort((a, b) => (d.status.ports[b].preferred ? 1 : 0) - (d.status.ports[a].preferred ? 1 : 0)))
			if (!order.includes(id)) order.push(id);

		const inputs = {};
		const area = E('div');
		const desc = E('p', { 'class': 'mm-note' });
		const buttons = Object.keys(modeInfo).map(m => E('button', {
			'class': 'btn cbi-button', type: 'button',
			disabled: m === 'health' && d.status && !d.status.observations_supported ? '' : null,
			title: m === 'health' && d.status && !d.status.observations_supported ? _('The kernel does not report port observations') : null,
			click: () => { mode = m; draw(); }
		}, modeInfo[m][0]));

		const draw = () => {
			buttons.forEach((b, i) => b.classList.toggle('mm-on', Object.keys(modeInfo)[i] === mode));
			desc.textContent = modeInfo[mode][1];
			let content = '';
			if (mode === 'manual')
				content = E('div', {}, [E('p', {}, _('Port to use:')), ...ids.map(id => E('label', { style: 'display:block' }, [
					E('input', { type: 'radio', name: 'mm-port-' + d.device, value: id, checked: id === manualPort ? '' : null,
						change: ev => { manualPort = ev.target.value; } }), ' ', portLabel(d, id)]))]);
			else if (mode === 'health')
				content = E('div', {}, [E('p', {}, _('Priority order (first is preferred):')),
					E('ol', { 'class': 'mm-order' }, order.map((id, i) => E('li', {}, [
						E('strong', {}, portLabel(d, id)),
						i > 0 ? E('button', { 'class': 'btn cbi-button', type: 'button', title: _('Move up'),
							click: () => { order.splice(i - 1, 0, order.splice(i, 1)[0]); draw(); } }, '↑') : ''
					])))]);
			dom.content(area, content);
		};

		const v = this.values(ctx);
		const fields = timing.map(k => {
			inputs[k] = E('input', { type: 'number', min: k === 'standby_trial_s' ? 0 : 1, max: 3600, value: v[k],
				placeholder: ctx.defaults[k], 'class': 'cbi-input-text' });
			return E('label', { 'class': 'mm-field' }, [E('span', {}, timingInfo[k][0]),
				E('span', {}, [inputs[k], ' s']), E('small', {}, _('%s Default: %s s.').format(timingInfo[k][1], ctx.defaults[k]))]);
		});

		const save = E('button', { 'class': 'btn cbi-button cbi-button-apply', type: 'button', click: ui.createHandlerFn(this, async () => {
			const values = {};
			for (const k of timing) values[k] = inputs[k].value === '' ? ctx.defaults[k] : inputs[k].value;
			const ports = mode === 'manual' ? [manualPort] : mode === 'health' ? order : [];
			if (mode !== configuredMode(d) || (mode === 'manual' && manualPort !== String(d.status && d.status.active)))
				if (!await this.confirmSwitch(_('Apply the new mode?'), modeInfo[mode][1]))
					return;
			await this.send(ctx, mode, ports, values);
		}) }, _('Save and apply'));

		draw();
		return E('div', { 'class': 'mm-controls' }, [
			E('h4', {}, _('Port selection')),
			E('div', { 'class': 'mm-modes' }, buttons), desc, area,
			E('details', { 'class': 'mm-advanced' }, [E('summary', {}, _('Advanced timings (health check)')), ...fields]),
			E('div', { 'class': 'mm-row' }, save)
		]);
	},

	renderLive: function(ctx) {
		const d = ctx.d, rate = ctx.rate;
		const actions = {
			auto: ui.createHandlerFn(this, async () => {
				if (await this.confirmSwitch(_('Back to automatic?'), modeInfo.auto[1]))
					await this.send(ctx, 'auto', [], this.values(ctx));
			}),
			use: async id => {
				if (await this.confirmSwitch(_('Use %s?').format(portLabel(d, id)),
					_('The mux switches to %s and stays there (manual mode) until you choose otherwise.').format(portLabel(d, id))))
					await this.send(ctx, 'manual', [id], this.values(ctx));
			}
		};
		const pick = id => {
			const el = document.getElementById('mm-card-%s-%s'.format(d.device, id));
			if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
		};
		const out = alerts(d).map(([level, text]) => E('div', { 'class': 'alert-message mm-alert ' + level }, text));
		if (d.status) {
			out.push(diagram(d, rate, pick), summary(d, rate, actions),
				E('div', { 'class': 'mm-cards' }, Object.keys(d.status.ports).map(id => portCard(d, id, actions))));
		}
		out.push(history(d), rawStatus(d));
		return out;
	},

	render: function(data) {
		const devices = (data && data.devices) || [];
		const panels = [], contexts = [];
		for (const d of devices) {
			const ctx = { d, defaults: data.defaults, rate: null, prev: null, live: E('div') };
			ctx.refresh = () => dom.content(ctx.live, this.renderLive(ctx));
			ctx.update = nd => {
				const now = Date.now() / 1000, c = nd && nd.netdev;
				if (c && ctx.prev && now > ctx.prev.t && c.rx_bytes >= ctx.prev.rx && c.tx_bytes >= ctx.prev.tx)
					ctx.rate = { rx: (c.rx_bytes - ctx.prev.rx) * 8 / (now - ctx.prev.t), tx: (c.tx_bytes - ctx.prev.tx) * 8 / (now - ctx.prev.t) };
				ctx.prev = c ? { t: now, rx: c.rx_bytes, tx: c.tx_bytes } : null;
				if (nd) {
					const config = ctx.d.config;
					ctx.d = nd;
					ctx.d.config = config;
				}
				ctx.refresh();
			};
			ctx.update(d);
			contexts.push(ctx);
			panels.push(E('div', { 'class': 'cbi-section mm-panel' }, [
				E('h3', {}, d.netdev ? '%s · %s'.format(d.netdev.name, d.device) : d.device),
				ctx.live,
				this.renderControls(ctx)
			]));
		}

		poll.add(async () => {
			const s = await status();
			for (const ctx of contexts)
				ctx.update(((s && s.devices) || []).find(d => d.device === ctx.d.device));
		}, 2);

		return E('div', {}, [
			E('style', {}, css),
			E('h2', {}, _('MII multiplexers')),
			E('p', { 'class': 'cbi-section-descr' }, devices.length ?
				_('Choose which physical port (for example RJ45 or SFP) is connected to the network interface. Click a port in the diagram to see its details.') :
				_('No MII multiplexer is bound on this device.')),
			...panels
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
