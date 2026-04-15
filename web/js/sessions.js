
const Sessions = {
    all: [],
    activeId: null,

    async init() {
        await this.refresh();
        this.renderManager();
    },

    async refresh() {
        try {
            const res = await fetch('/api/sessions');
            const data = await res.json();
            this.all = data.sessions || [];
        } catch (e) {
            console.error("Failed to load sessions", e);
        }
    },

    async create(name, sources = []) {
        const newSession = {
            name: name,
            created: Date.now(),
            sources: sources // [{terminal_id, label, color}]
        };

        try {
            const res = await fetch('/api/sessions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newSession)
            });
            const created = await res.json();
            this.all.push(created);
            this.activate(created.id);
            this.renderManager();
            return created;
        } catch (e) {
            console.error("Failed to create session", e);
        }
    },

    async delete(id) {
        if (!confirm("Delete this session?")) return;
        try {
            await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
            this.all = this.all.filter(s => s.id !== id);
            if (this.activeId === id) {
                this.activeId = null;
                // clear view?
            }
            this.renderManager();
        } catch (e) {
            console.error("Failed to delete session", e);
        }
    },

    activate(id) {
        this.activeId = id;
        const session = this.all.find(s => s.id === id);
        if (session) {
            // Logic to filter the terminal list based on session sources
            // For now, simpler implementation: Just verify it exists
            console.log("Activated session:", session.name);
            if (window.App) {
                window.App.loadSession(session);
            }
        }
        this.renderManager();
    },

    renderManager() {
        const container = document.querySelector('#session-list');
        if (!container) return;

        container.innerHTML = '';

        this.all.forEach(sess => {
            const el = document.createElement('div');
            el.className = `session-item ${sess.id === this.activeId ? 'active' : ''}`;
            el.innerHTML = `
                <span class="session-name">${sess.name}</span>
                <button class="session-delete" title="Delete">×</button>
            `;

            el.onclick = (e) => {
                if (e.target.classList.contains('session-delete')) {
                    e.stopPropagation();
                    this.delete(sess.id);
                } else {
                    this.activate(sess.id);
                }
            };

            container.appendChild(el);
        });
    }
};

window.Sessions = Sessions;
