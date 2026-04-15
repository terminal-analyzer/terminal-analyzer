const App = {};
const State = {
    terminals: [],
    activeTerminalId: null,
    commands: [],
    activeCommandId: null,
    includePatterns: [],
    excludePatterns: [],
    caseSensitive: false,
    diffMode: false,
    diffSelection: [],
    activeSession: null,
    activeCommandOffset: 0,
    contextLines: 0
};
window.App = App;
window.State = State;

const API = {
    baseUrl: '/api', // Relative path since we serve from same origin

    async getTerminals() {
        const response = await fetch(`${this.baseUrl}/terminals`);
        return (await response.json()).terminals;
    },

    async getCommands(terminalId) {
        const response = await fetch(`${this.baseUrl}/terminals/${terminalId}/commands`);
        return (await response.json()).commands;
    },

    async getCommand(terminalId, commandId, offset = 0) {
        let url = `${this.baseUrl}/terminals/${terminalId}/commands/${commandId}`;
        if (offset > 0) url += `?offset=${offset}`;
        const response = await fetch(url);
        return await response.json();
    }
};



Object.assign(App, {
    async init() {
        this.bindEvents();
        await this.refreshTerminals();

        // Initialize Sessions
        if (window.Sessions) {
            await window.Sessions.init();
        }

        if (window.Viewer) {
            window.Viewer.init();
        }

        this.startPolling();
    },

    bindEvents() {
        // Regex Inputs
        document.querySelector('#include-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.addRegex(e.target, 'include');
        });
        document.querySelector('#include-input').addEventListener('input', () => this.updateViewerFilters());

        document.querySelector('#exclude-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.addRegex(e.target, 'exclude');
        });
        document.querySelector('#exclude-input').addEventListener('input', () => this.updateViewerFilters());

        document.querySelector('#regex-case').addEventListener('change', (e) => {
            State.caseSensitive = e.target.checked;
            this.updateViewerFilters();
        });

        document.querySelector('#context-lines').addEventListener('input', (e) => {
            State.contextLines = parseInt(e.target.value, 10) || 0;
            this.updateViewerFilters();
        });

        // Clear All Buttons
        document.querySelector('#btn-clear-include').onclick = () => this.clearRegex('include');
        document.querySelector('#btn-clear-exclude').onclick = () => this.clearRegex('exclude');

        // New Session Button
        const btnNewSession = document.querySelector('#btn-new-session');
        if (btnNewSession) {
            btnNewSession.onclick = () => this.promptNewSession();
        }

        // Selection Actions
        document.querySelector('#btn-deselect-all').onclick = () => this.deselectAll();
        document.querySelector('#btn-copy-selection').onclick = () => this.copySelectedLines();
        document.querySelector('#btn-save-selection').onclick = () => this.exportSelectedLines();
        document.querySelector('#btn-scroll-top').onclick = () => {
            if (window.Viewer && window.Viewer.scroller) {
                window.Viewer.scroller.scroller.scrollTop = 0;
            }
        };
        document.querySelector('#btn-scroll-bottom').onclick = () => {
            if (window.Viewer && window.Viewer.scroller) {
                window.Viewer.scroller.scrollToBottom();
            }
        };

        // Diff Controls
        document.querySelector('#btn-diff-select').onclick = () => this.toggleDiffSelection();
        document.querySelector('#btn-close-diff').onclick = () => this.closeDiff();

        // Connect Helper
        const btnConnect = document.querySelector('#btn-connect-helper');
        if (btnConnect) {
            btnConnect.onclick = () => {
                document.querySelector('#connect-modal').classList.remove('hidden');
            };
        }

        const btnCloseConnect = document.querySelector('#btn-close-connect');
        if (btnCloseConnect) {
            btnCloseConnect.onclick = () => document.querySelector('#connect-modal').classList.add('hidden');
        }

        // Copy code block in modal
        document.querySelectorAll('.btn-copy-code').forEach(btn => {
            btn.onclick = async () => {
                const code = btn.getAttribute('data-code');
                await navigator.clipboard.writeText(code);
                const originalText = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = originalText, 2000);
            };
        });

        // Global Keyboard Shortcuts
        window.addEventListener('keydown', (e) => {
            // '/' to focus include search
            if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
                e.preventDefault();
                document.querySelector('#include-input').focus();
            }
            // 'Esc' to close diff or deselect
            if (e.key === 'Escape') {
                if (!document.querySelector('#diff-pane').classList.contains('hidden')) {
                    this.closeDiff();
                }
            }
        });
    },

    toggleDiffSelection() {
        const cmdId = State.activeCommandId;
        if (!cmdId) return;

        // Find full command object
        const cmd = State.commands.find(c => c.id === cmdId);
        if (!cmd) return;

        // Toggle existence in selection
        const index = State.diffSelection.findIndex(c => c.id === cmdId);
        if (index >= 0) {
            State.diffSelection.splice(index, 1);
        } else {
            if (State.diffSelection.length >= 2) {
                // If already 2, maybe replace the older one? Or just warn?
                // Let's replace the first one (FIFO) to keep it simple or strictly allow max 2.
                // Strictly max 2 seems better for clarity.
                State.diffSelection.shift();
            }
            State.diffSelection.push(cmd);
        }

        this.updateDiffUI();

        if (State.diffSelection.length === 2) {
            this.showDiff();
        }
    },

    updateDiffUI() {
        const btn = document.querySelector('#btn-diff-select');
        const isActive = State.diffSelection.find(c => c.id === State.activeCommandId);

        if (isActive) {
            btn.textContent = "Selected (Click to Unselect)";
            btn.classList.add('active');
        } else {
            btn.textContent = "Select for Diff";
            btn.classList.remove('active');
        }

        // Update selection count indicator?
        // Maybe change button text to "Select for Diff (1/2)"
        if (!isActive && State.diffSelection.length > 0) {
            btn.textContent = `Select for Diff (${State.diffSelection.length}/2)`;
        }
    },

    async showDiff() {
        const [cmd1, cmd2] = State.diffSelection;
        // Fetch full content if not already full?
        // loadCommand fetches full content. But commands in State.commands might be summaries?
        // wait, API.getCommands returns full list? 
        // Actually viewer loads full content on demand. 
        // We need to fetch full text for both.

        const fullCmd1 = await API.getCommand(cmd1.terminal_id || State.activeTerminalId, cmd1.id);
        const fullCmd2 = await API.getCommand(cmd2.terminal_id || State.activeTerminalId, cmd2.id);

        // Render Diff
        document.querySelector('#viewer-pane').classList.add('hidden');
        document.querySelector('#diff-pane').classList.remove('hidden');

        // Left
        document.querySelector('#diff-left-meta').textContent = `${fullCmd1.cmd} (${this.parseDate(fullCmd1.timestamp_start).toLocaleTimeString()})`;
        // Right
        document.querySelector('#diff-right-meta').textContent = `${fullCmd2.cmd} (${this.parseDate(fullCmd2.timestamp_start).toLocaleTimeString()})`;

        // Compute Diff
        const text1 = fullCmd1.output_clean || fullCmd1.output_raw || fullCmd1.output || "";
        const text2 = fullCmd2.output_clean || fullCmd2.output_raw || fullCmd2.output || "";
        const diffs = window.Diff.compute(text1, text2);

        // Render
        this.renderDiffContent(diffs);
    },

    renderDiffContent(diffs) {
        const leftEl = document.querySelector('#diff-left-content');
        const rightEl = document.querySelector('#diff-right-content');
        leftEl.innerHTML = '';
        rightEl.innerHTML = '';

        diffs.forEach(part => {
            const divLeft = document.createElement('div');
            divLeft.className = 'diff-line';
            const divRight = document.createElement('div');
            divRight.className = 'diff-line';

            if (part.type === 'same') {
                divLeft.classList.add('diff-same');
                divLeft.textContent = part.content;
                divRight.classList.add('diff-same');
                divRight.textContent = part.content;
                leftEl.appendChild(divLeft);
                rightEl.appendChild(divRight);
            } else if (part.type === 'del') {
                divLeft.classList.add('diff-del');
                divLeft.textContent = part.content;
                leftEl.appendChild(divLeft);

                divRight.innerHTML = '&nbsp;';
                rightEl.appendChild(divRight);
            } else if (part.type === 'add') {
                divRight.classList.add('diff-add');
                divRight.textContent = part.content;
                rightEl.appendChild(divRight);

                divLeft.innerHTML = '&nbsp;';
                leftEl.appendChild(divLeft);
            } else if (part.type === 'change') {
                // Word-level diff
                // Left side: same + del
                // Right side: same + add

                part.subDiff.forEach(sub => {
                    const span = document.createElement('span');
                    span.textContent = sub.content;

                    if (sub.type === 'same') {
                        divLeft.appendChild(span.cloneNode(true));
                        divRight.appendChild(span);
                    } else if (sub.type === 'del') {
                        const s = span.cloneNode(true);
                        s.className = 'diff-word-del'; // Need CSS for this
                        divLeft.appendChild(s);
                    } else if (sub.type === 'add') {
                        const s = span.cloneNode(true);
                        s.className = 'diff-word-add'; // Need CSS for this
                        divRight.appendChild(s);
                    }
                });

                leftEl.appendChild(divLeft);
                rightEl.appendChild(divRight);
            }
        });
    },

    closeDiff() {
        document.querySelector('#diff-pane').classList.add('hidden');
        document.querySelector('#viewer-pane').classList.remove('hidden');
        // Clear selection or keep it?
        // Maybe clear to allow new flow.
        State.diffSelection = [];
        this.updateDiffUI();
    },

    promptNewSession() {
        const modal = document.querySelector('#session-modal');
        const nameInput = document.querySelector('#session-name-input');
        const list = document.querySelector('#session-terminals-list');
        const btnSave = document.querySelector('#btn-save-session');
        const btnCancel = document.querySelector('#btn-cancel-session');

        // Reset
        nameInput.value = '';
        list.innerHTML = '';

        // Populate terminals
        State.terminals.forEach(term => {
            const label = document.createElement('label');
            label.className = 'terminal-checkbox';

            // Check if active
            const checked = term.id === State.activeTerminalId ? 'checked' : '';

            label.innerHTML = `
                <input type="checkbox" value="${term.id}" ${checked}>
                <span>${term.label}</span>
            `;
            list.appendChild(label);
        });

        modal.classList.remove('hidden');
        nameInput.focus();

        // Handler wrappers to remove listeners later (or just use one-time listeners)
        // For simplicity, we clone nodes to strip old listeners

        const close = () => {
            modal.classList.add('hidden');
        };

        btnCancel.onclick = close;

        btnSave.onclick = async () => {
            const name = nameInput.value.trim();
            if (!name) {
                nameInput.style.borderColor = '#f38ba8';
                return;
            }

            const sources = [];
            list.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                const term = State.terminals.find(t => t.id === cb.value);
                if (term) {
                    sources.push({
                        terminal_id: term.id,
                        label: term.label,
                        color: '#e06c75' // Default color for now, could be random
                    });
                }
            });

            if (window.Sessions) {
                await window.Sessions.create(name, sources);
            }
            close();
        };
    },

    async loadSession(session) {
        State.activeSession = session;
        console.log("App loading session:", session);
        // Clear active single terminal if it's not in the session?
        // For now, keep it simple.
        this.renderSidebar();
        await this.refreshTimeline(); // Fetch all commands for session
    },

    addRegex(input, type) {
        const value = input.value.trim();
        if (!value) return;

        if (type === 'include') {
            State.includePatterns.push(value);
        } else {
            State.excludePatterns.push(value);
        }

        input.value = '';
        this.renderChips(type);
        this.updateViewerFilters();
    },

    removeRegex(type, index) {
        if (type === 'include') {
            State.includePatterns.splice(index, 1);
        } else {
            State.excludePatterns.splice(index, 1);
        }
        this.renderChips(type);
        this.updateViewerFilters();
    },

    clearRegex(type) {
        if (type === 'include') {
            State.includePatterns = [];
            document.querySelector('#include-input').value = '';
        } else {
            State.excludePatterns = [];
            document.querySelector('#exclude-input').value = '';
        }
        this.renderChips(type);
        this.updateViewerFilters();
    },

    renderChips(type) {
        const container = document.querySelector(`#${type}-chips`);
        const patterns = type === 'include' ? State.includePatterns : State.excludePatterns;

        container.innerHTML = '';
        patterns.forEach((pat, idx) => {
            const chip = document.createElement('span');
            chip.className = 'regex-chip';
            const matchColors = ['#fab387', '#89b4fa', '#a6e3a1', '#b4befe'];
            const color = type === 'include' ? matchColors[idx % matchColors.length] : '#f38ba8';
            chip.innerHTML = `
                <span class="chip-color" style="background: ${color}"></span>
                <span class="chip-text" title="${pat}">${pat}</span>
                <button class="chip-remove">×</button>
            `;
            chip.querySelector('.chip-remove').onclick = () => this.removeRegex(type, idx);
            chip.querySelector('.chip-text').ondblclick = (e) => {
                e.stopPropagation();
                this.editChipInline(chip, type, idx);
            };
            container.appendChild(chip);
        });
    },

    editChipInline(chip, type, idx) {
        const patterns = type === 'include' ? State.includePatterns : State.excludePatterns;
        const textSpan = chip.querySelector('.chip-text');
        const currentValue = patterns[idx];

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'chip-edit-input';
        input.value = currentValue;

        textSpan.replaceWith(input);
        input.focus();
        input.select();

        const commit = () => {
            const newValue = input.value.trim();
            if (newValue && newValue !== currentValue) {
                patterns[idx] = newValue;
                this.renderChips(type);
                this.updateViewerFilters();
            } else if (!newValue) {
                // Empty = delete
                this.removeRegex(type, idx);
            } else {
                // Unchanged, just re-render
                this.renderChips(type);
            }
        };

        input.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                input.blur();
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                this.renderChips(type); // cancel edit
            }
        };

        input.onblur = commit;
    },

    renderRegexChips() {
        this.renderChips('include');
        this.renderChips('exclude');
    },

    updateViewerFilters() {
        const includeVal = document.querySelector('#include-input').value.trim();
        const excludeVal = document.querySelector('#exclude-input').value.trim();

        const includes = [...State.includePatterns];
        let pendingIndex = -1;
        if (includeVal) {
            pendingIndex = includes.length;
            includes.push(includeVal);
        }

        const excludes = [...State.excludePatterns];
        if (excludeVal) excludes.push(excludeVal);

        if (window.Viewer) {
            window.Viewer.setFilters(
                includes,
                excludes,
                State.caseSensitive,
                pendingIndex,
                State.contextLines
            );
        }

        this.updateActiveRegexDisplay('include', includes);
        this.updateActiveRegexDisplay('exclude', excludes);
    },

    updateActiveRegexDisplay(type, patterns) {
        const el = document.querySelector(`#${type}-active`);
        if (!el) return;

        if (patterns.length === 0) {
            el.classList.remove('visible');
            el.innerHTML = '';
            return;
        }

        const combined = patterns.length > 1 ? `(?:${patterns.join('|')})` : patterns[0];

        el.classList.add('visible');
        el.innerHTML = `
            <span class="regex-active-text" title="${combined}">${combined}</span>
            <button class="btn-copy-active" title="Copy regex">Copy</button>
        `;

        el.querySelector('.btn-copy-active').onclick = async (e) => {
            const btn = e.target;
            try {
                await navigator.clipboard.writeText(combined);
                btn.textContent = 'Copied!';
                btn.classList.add('copied');
                setTimeout(() => {
                    btn.textContent = 'Copy';
                    btn.classList.remove('copied');
                }, 1500);
            } catch (err) {
                console.error('Failed to copy:', err);
            }
        };
    },

    async copyAppliedRegex() {
        const includeVal = document.querySelector('#include-input').value.trim();
        const includes = [...State.includePatterns];
        if (includeVal) includes.push(includeVal);

        if (includes.length === 0) return;

        // Wrap in non-capturing group and join with OR
        const combined = includes.length > 1 ? `(?:${includes.join('|')})` : includes[0];

        try {
            await navigator.clipboard.writeText(combined);
            const btn = document.querySelector('#btn-copy-regex');
            const originalHtml = btn.innerHTML;
            btn.classList.add('success');
            btn.innerHTML = 'Copied!';
            setTimeout(() => {
                btn.classList.remove('success');
                btn.innerHTML = originalHtml;
            }, 2000);
        } catch (err) {
            console.error('Failed to copy regex:', err);
        }
    },

    async refreshTerminals() {
        const terminals = await API.getTerminals();
        State.terminals = terminals;
        this.renderSidebar();
    },

    async refreshTimeline() {
        // If session active, fetch all sources and merge.
        // If no session, fetch activeTerminalId.

        let allCommands = [];

        if (State.activeSession && State.activeSession.sources) {
            const promises = State.activeSession.sources.map(async (source) => {
                const cmds = await API.getCommands(source.terminal_id);
                // Enrich with color/label
                return cmds.map(c => ({
                    ...c,
                    sourceColor: source.color || '#e06c75',
                    terminal_label: source.label
                }));
            });
            const results = await Promise.all(promises);
            allCommands = results.flat();
        } else if (State.activeTerminalId) {
            const cmds = await API.getCommands(State.activeTerminalId);
            allCommands = cmds;
        }

        // Sort by timestamp descending (newest at top)
        allCommands.sort((a, b) => b.timestamp_start - a.timestamp_start);

        State.commands = allCommands;
        this.renderCommandList();
    },

    // Legacy method name mapped to new logic
    async refreshCommands(terminalId) {
        // If we are in "single terminal mode" (no session or just clicked a terminal in list)
        // We might want to switch to just that terminal?
        // For now, let's assume clicking a terminal in the list sets it as active
        // and if it's not a session view, we show it.
        // If we ARE in a session view, maybe we highlight it but still show full timeline?
        // Let's keep it simple: Single terminal click -> Single terminal view (clears session?)
        // Or if we want to support "Focus within session", that's complex.

        // MVP: Clicking a terminal allows you to focus on it.
        // If we want to support sessions, we need a way to "View Session Timeline".
        // Maybe creating a session activates it. Clicking a terminal activates that terminal (deactivates session view?).
        // Sessions.activeId tracks active session.

        // If refreshCommands is called, it's usually because we want to see THAT terminal.
        // So we might clear activeSession?
        // Actually, let's update refreshTimeline to handle this.

        await this.refreshTimeline();
    },

    // Renamed helper
    selectTerminal(id) {
        State.activeTerminalId = id;
        State.activeSession = null; // Exit session mode if specific terminal selected?
        // Or maybe strictly clicking "Session" activates session, Clicking "Terminal" activates terminal.
        if (window.Sessions) window.Sessions.activeId = null; // clear UI highlight in session manager

        this.refreshTimeline();
        this.renderSidebar();
        if (window.Sessions) window.Sessions.renderManager();
    },

    startPolling() {
        setInterval(async () => {
            await this.refreshTerminals();
            await this.refreshTimeline();

            // Live tailing of currently viewed command
            const activeId = State.activeCommandId;
            if (activeId) {
                const terminalId = State.activeTerminalId; // fallback logic in loadCommand
                // We need to know if the command IS live.
                // State.commands might have this info.
                const cmdSummary = State.commands.find(c => c.id === activeId);
                if (cmdSummary && cmdSummary.is_running) {
                    const update = await API.getCommand(cmdSummary.terminal_id || terminalId, activeId, State.activeCommandOffset);
                    if (update.new_output) {
                        State.activeCommandOffset = update.new_offset;
                        if (window.Viewer) {
                            window.Viewer.appendLines(update.new_output);
                        }
                    }
                    if (!update.is_running) {
                        // Mark as finished locally to stop polling
                        cmdSummary.is_running = false;
                        cmdSummary.exit_code = update.exit_code;
                        this.renderCommandList();
                    }
                }
            }
        }, 2000);
    },

    renderSidebar() {
        if (!window.Sidebar) return;
        window.Sidebar.renderTerminals(State.terminals, State.activeTerminalId);
    },

    renderCommandList() {
        if (!window.Sidebar) return;
        window.Sidebar.renderTimeline(State.commands, State.activeCommandId);
    },

    async loadCommand(cmd) {
        State.activeCommandId = cmd.id;
        State.activeCommandOffset = 0;
        this.renderCommandList();

        const terminalId = cmd.terminal_id || State.activeTerminalId;
        const fullCmd = await API.getCommand(terminalId, cmd.id);
        State.activeCommandOffset = fullCmd.new_offset || 0;

        // Update Header
        document.querySelector('#command-header').classList.remove('hidden');
        document.querySelector('#cmd-string').textContent = fullCmd.cmd;
        document.querySelector('#cmd-timestamp').textContent = this.parseDate(fullCmd.timestamp_start).toLocaleString();

        // Exit code
        const exitEl = document.querySelector('#cmd-exit-code');
        if (fullCmd.is_running) {
            exitEl.textContent = 'running';
            exitEl.style.color = '#fab387';
        } else if (fullCmd.exit_code === 0) {
            exitEl.textContent = 'exit 0';
            exitEl.style.color = '#a6e3a1';
        } else {
            exitEl.textContent = `exit ${fullCmd.exit_code}`;
            exitEl.style.color = '#f38ba8';
        }

        // Use Viewer module
        window.Viewer.loadCommand(fullCmd);

        this.updateDiffUI();
    },

    updateLineCount(totalLines, filteredLines) {
        const el = document.querySelector('#cmd-line-count');
        if (!el) return;
        if (filteredLines < totalLines) {
            el.innerHTML = `<span class="line-count-filtered">${filteredLines}</span> / ${totalLines} lines`;
        } else {
            el.textContent = `${totalLines} lines`;
        }
    },

    updateSelectionUI(count) {
        const deselectBtn = document.querySelector('#btn-deselect-all');
        const copyBtn = document.querySelector('#btn-copy-selection');
        const saveBtn = document.querySelector('#btn-save-selection');
        if (!copyBtn || !saveBtn || !deselectBtn) return;

        if (count > 0) {
            deselectBtn.classList.add('visible');
            copyBtn.classList.add('visible');
            saveBtn.classList.add('visible');
            document.querySelector('#copy-sel-count').textContent = count;
            document.querySelector('#save-sel-count').textContent = count;
        } else {
            deselectBtn.classList.remove('visible');
            copyBtn.classList.remove('visible');
            saveBtn.classList.remove('visible');
        }
    },

    deselectAll() {
        if (!window.Viewer) return;
        window.Viewer.selectedLines.clear();
        window.Viewer.activeLine = null;
        window.Viewer.scroller.render();
        window.Viewer.updateSelectionUI();
    },

    async copySelectedLines() {
        if (!window.Viewer) return;
        const text = window.Viewer.getSelectedText();
        if (!text) return;

        try {
            await navigator.clipboard.writeText(text);
            const btn = document.querySelector('#btn-copy-selection');
            btn.classList.add('copied');
            const orig = btn.innerHTML;
            btn.innerHTML = 'Copied!';
            setTimeout(() => {
                btn.classList.remove('copied');
                btn.innerHTML = orig;
            }, 1500);
        } catch (err) {
            console.error('Failed to copy:', err);
        }
    },

    exportSelectedLines() {
        if (!window.Viewer) return;
        const text = window.Viewer.getSelectedText();
        if (!text) return;

        const cmd = State.commands.find(c => c.id === State.activeCommandId);
        const cmdName = (cmd?.cmd || 'output').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 30);
        const filename = `${cmdName}_selected.txt`;

        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    parseDate(ts) {
        if (!ts) return new Date();
        // If ts is > 10^12, it's probably milliseconds already
        if (ts > 10000000000) {
            return new Date(ts);
        }
        return new Date(ts * 1000);
    }
});

document.addEventListener('DOMContentLoaded', () => App.init());
