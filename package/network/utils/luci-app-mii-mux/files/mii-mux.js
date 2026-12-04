'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

const status = rpc.declare({ object: 'mii-mux', method: 'status' });
const timing = ['down_s', 'clear_s', 'stable_s', 'timeout_s', 'cooldown_s', 'standby_trial_s'];
const apply = rpc.declare({ object: 'mii-mux', method: 'apply', params: ['device', 'mode', 'ports', ...timing] });

function show(s) {
	if (!s) return _('Controller not ready');
	return [`${s.mode}: ${_('commanded')}=${s.commanded}, ${_('active')}=${s.active}`,
		...Object.entries(s.ports).map(([id, p]) => `${id} (${p.kind}): ${_('available')}=${p.available}, ${_('carrier')}=${p.carrier}, LOS=${p.los}`),
		`${_('Errors (route / restore / activation)')}: ${s.route_error} / ${s.restore_error} / ${s.activation_error}`].join('\n');
}

return view.extend({
	load: function() { return status(); },
	render: function(data) {
		const panels = [], displays = new Map();
		for (const d of data.devices || []) {
			const cfg = d.config || {}, controls = {};
			const mode = E('select', {}, ['auto', 'manual', 'health'].map(v => E('option', { value: v }, v)));
			mode.value = cfg.mode || 'auto';
			const ports = E('input', { value: [].concat(cfg.ports || []).join(' ') });
			const display = E('pre', {}, show(d.status));
			displays.set(d.device, display);
			const fields = [E('label', {}, [_('Mode'), ' ', mode]), E('label', {}, [_('Port IDs in priority order (one for manual)'), ' ', ports])];
			for (const key of timing) {
				controls[key] = E('input', { type: 'number', min: key === 'standby_trial_s' ? 0 : 1, max: 3600, value: cfg[key] ?? data.defaults[key] });
				fields.push(E('label', {}, [key + ' ', controls[key]]));
			}
			const save = E('button', { 'class': 'btn cbi-button-apply', click: ui.createHandlerFn(this, async () => {
				const ids = mode.value === 'auto' ? [] : ports.value.trim().split(/\s+/).filter(Boolean);
				const r = await apply(d.device, mode.value, ids, ...timing.map(k => Number(controls[k].value)));
				ui.addNotification(null, E('p', {}, r.message), r.ok ? 'info' : 'error');
			}) }, _('Save and apply'));
			panels.push(E('section', { 'class': 'cbi-section' }, [E('h3', {}, d.device), display,
				...fields.map(f => E('p', {}, f)), save]));
		}
		poll.add(async () => {
			const s = await status();
			for (const [name, el] of displays) el.textContent = show(s.devices.find(d => d.device === name)?.status);
		}, 5);
		return E('div', {}, [E('h2', {}, _('MII multiplexers')), E('p', {}, panels.length ?
			_('Changing the active route interrupts traffic. Health mode tries candidate ports and confirms carrier before accepting them.') : _('No bound MII multiplexer.')), ...panels]);
	},
	handleSaveApply: null, handleSave: null, handleReset: null
});
