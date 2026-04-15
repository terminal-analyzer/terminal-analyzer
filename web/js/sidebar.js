
const Sidebar = {
    init() {
        // Any event listeners specific to sidebar items?
        // App.js handles most, but we could move them here.
    },

    renderTerminals(terminals, activeTerminalId) {
        const legend = document.querySelector('#terminal-legend');
        legend.innerHTML = '';

        terminals.forEach(term => {
            const box = document.createElement('div');
            box.className = 'source-box';
            if (term.id === activeTerminalId && !window.State.activeSession) {
                box.classList.add('active-terminal');
            }

            const color = term.color || '#89b4fa';
            const isLive = term.status === 'live';

            box.classList.add(isLive ? 'source-live' : 'source-exited');

            let badge = '';
            if (isLive) {
                badge = '<span class="status-badge status-live">Live</span>';
            } else {
                badge = '<span class="status-badge status-exited">Exited</span>';
            }

            box.innerHTML = `
                <span class="source-dot" style="background: ${color}"></span>
                <span class="source-label">${term.label}</span>
                ${badge}
            `;

            box.onclick = () => {
                window.App.selectTerminal(term.id);
            };
            legend.appendChild(box);
        });
    },

    renderTimeline(commands, activeCommandId) {
        const list = document.querySelector('#command-list');

        if (commands.length === 0) {
            list.innerHTML = '<div class="empty-state">No commands found.</div>';
            return;
        }

        // Remove any leftover empty-state or placeholder messages
        list.querySelectorAll('.empty-state, .placeholder').forEach(el => el.remove());

        // Build a map of existing entries by command id for DOM reuse
        const existingEntries = new Map();
        list.querySelectorAll('.command-entry').forEach(el => {
            if (el.dataset.cmdId) existingEntries.set(el.dataset.cmdId, el);
        });

        const newIds = new Set(commands.map(c => c.id));

        // Remove entries that no longer exist
        existingEntries.forEach((el, id) => {
            if (!newIds.has(id)) el.remove();
        });

        commands.forEach((cmd, i) => {
            let el = existingEntries.get(cmd.id);
            const isNew = !el;

            if (isNew) {
                el = document.createElement('div');
                el.className = 'command-entry';
                el.dataset.cmdId = cmd.id;
                el.onclick = () => window.App.loadCommand(cmd);
            }

            // Update active state
            el.classList.toggle('active', cmd.id === activeCommandId);

            const time = new Date(cmd.timestamp_start * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

            // Determine status class
            let statusClass = 'dot-running';
            if (cmd.is_running === false) {
                statusClass = cmd.exit_code === 0 ? 'dot-success' : 'dot-error';
            }

            // Only update innerHTML if content changed (avoid disrupting hover)
            const newHtml = `
                <span class="terminal-dot ${statusClass}" title="Exit Code: ${cmd.exit_code ?? 'running'}"></span>
                <div class="cmd-info">
                    <div class="cmd-top">
                        <span class="cmd-text">${this.escapeHtml(cmd.cmd)}</span>
                    </div>
                    <div class="cmd-bottom">
                         <span class="cmd-time">${time}</span>
                         <span class="cmd-exit ${cmd.exit_code === 0 ? 'exit-success' : 'exit-error'}">${cmd.exit_code ?? ''}</span>
                    </div>
                </div>
            `;

            if (el.innerHTML !== newHtml) {
                el.innerHTML = newHtml;
            }

            // Insert in correct position
            const currentAtPosition = list.children[i];
            if (currentAtPosition !== el) {
                list.insertBefore(el, currentAtPosition || null);
            }
        });
    },

    escapeHtml(text) {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }
};

window.Sidebar = Sidebar;
