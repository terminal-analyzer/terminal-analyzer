
const Viewer = {
    currentCommand: null,

    scroller: null,

    activeLine: null,
    selectedLines: new Set(),
    anchorLine: null, // Start of shift-selection range

    init() {
        const container = document.querySelector('#viewer-pane');
        this.scroller = new VirtualScroller(container, {
            itemHeight: 28, // Matches CSS line height
            renderItem: (line) => this.renderLine(line)
        });

        // Hide the original content div
        document.querySelector('#viewer-content').style.display = 'none';

        // Make scroller focusable for keyboard events
        this.scroller.scroller.setAttribute('tabindex', '0');

        // Click delegation for line selection
        this.scroller.scroller.addEventListener('click', (e) => {
            const lineEl = e.target.closest('.output-line');
            if (!lineEl) return;
            const lineIndex = parseInt(lineEl.dataset.line, 10);
            if (isNaN(lineIndex)) return;

            this.activeLine = lineIndex;
            this.anchorLine = null; // Clear range on click
            this.scroller.render();
            this.scroller.scroller.focus();
            this.updateSelectionUI();
        });

        // Keyboard navigation
        this.scroller.scroller.addEventListener('keydown', (e) => {
            if (!this.scroller.items.length) return;

            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                this.moveCursor(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey);
            } else if (e.key === ' ') {
                e.preventDefault();
                this.toggleSelection();
            } else if (e.key === 'Escape') {
                this.selectedLines.clear();
                this.activeLine = null;
                this.anchorLine = null;
                this.scroller.render();
                this.updateSelectionUI();
            }
        });
    },

    moveCursor(direction, shift = false) {
        const items = this.scroller.items;
        if (!items.length) return;

        if (this.activeLine === null) {
            this.activeLine = items[direction === 1 ? 0 : items.length - 1].index;
            this.anchorLine = null;
        } else {
            // Set anchor on first shift press
            if (shift && this.anchorLine === null) {
                this.anchorLine = this.activeLine;
            } else if (!shift) {
                this.anchorLine = null;
            }

            const currentPos = items.findIndex(item => item.index === this.activeLine);
            const nextPos = currentPos + direction;

            if (nextPos < 0 || nextPos >= items.length) return;
            this.activeLine = items[nextPos].index;

            this.scroller.scrollToIndex(nextPos);
        }

        this.scroller.render();
        this.updateSelectionUI();
    },

    // Get the set of line indices in the current shift-highlight range
    getHighlightedRange() {
        if (this.anchorLine === null || this.activeLine === null) return new Set();

        const items = this.scroller.items;
        const anchorPos = items.findIndex(item => item.index === this.anchorLine);
        const activePos = items.findIndex(item => item.index === this.activeLine);

        if (anchorPos === -1 || activePos === -1) return new Set();

        const start = Math.min(anchorPos, activePos);
        const end = Math.max(anchorPos, activePos);

        const range = new Set();
        for (let i = start; i <= end; i++) {
            range.add(items[i].index);
        }
        return range;
    },

    toggleSelection() {
        if (this.activeLine === null) return;

        // If there's a shift-highlight range, toggle all lines in range
        if (this.anchorLine !== null) {
            const range = this.getHighlightedRange();
            // Check if all are already selected — if so, deselect them
            const allSelected = [...range].every(i => this.selectedLines.has(i));
            range.forEach(i => {
                if (allSelected) {
                    this.selectedLines.delete(i);
                } else {
                    this.selectedLines.add(i);
                }
            });
            this.anchorLine = null; // Clear range after marking
        } else {
            // Single line toggle
            if (this.selectedLines.has(this.activeLine)) {
                this.selectedLines.delete(this.activeLine);
            } else {
                this.selectedLines.add(this.activeLine);
            }
            // Try to advance cursor down (no-op on last line)
            this.moveCursor(1);
        }

        this.scroller.render();
        this.updateSelectionUI();
    },

    getSelectedText() {
        if (this.selectedLines.size === 0) return '';

        const rawText = this.currentCommand?.output_clean || '';
        const allLines = rawText.split('\n');

        const sorted = [...this.selectedLines].sort((a, b) => a - b);
        return sorted
            .filter(i => i >= 0 && i < allLines.length)
            .map(i => allLines[i])
            .join('\n');
    },

    getSelectionCount() {
        return this.selectedLines.size;
    },

    updateSelectionUI() {
        if (window.App && window.App.updateSelectionUI) {
            window.App.updateSelectionUI(this.selectedLines.size);
        }
    },

    loadCommand(commandData) {
        this.currentCommand = commandData;
        if (!this.currentCommand.output_clean) {
            this.currentCommand.output_clean = commandData.output_raw || commandData.output || "";
        }

        // Reset selection state
        this.activeLine = null;
        this.selectedLines.clear();
        this.anchorLine = null;
        this.updateSelectionUI();

        this.render();
        if (this.currentCommand.is_running) {
            this.scroller.scrollToBottom();
        }
    },

    appendLines(newText) {
        if (!this.currentCommand) return;

        const isAtBottom = this.scroller.isAtBottom();

        this.currentCommand.output_clean += newText;

        this.render();

        if (isAtBottom) {
            this.scroller.scrollToBottom();
        }
    },

    setFilters(includes, excludes, caseSensitive, pendingIndex = -1, contextLines = 0) {
        this.includePatterns = includes;
        this.excludePatterns = excludes;
        this.caseSensitive = caseSensitive;
        this.pendingIndex = pendingIndex;
        this.contextLines = contextLines;
        this.render();
    },

    render() {
        if (!this.currentCommand) {
            this.scroller.setItems([]);
            return;
        }

        const rawText = this.currentCommand.output_clean || "";

        // Use RegexEngine to filter
        const result = window.RegexEngine.filterLines(
            rawText,
            this.includePatterns,
            this.excludePatterns,
            this.caseSensitive,
            this.contextLines || 0
        );

        // Mark pending matches
        if (this.pendingIndex !== -1) {
            result.lines.forEach(line => {
                line.matches.forEach(match => {
                    if (match.patternIndex === this.pendingIndex) {
                        match.isPending = true;
                    }
                });
            });
        }

        this.scroller.setItems(result.lines);

        // Report line counts to header
        const totalLines = rawText ? rawText.split('\n').length : 0;
        if (window.App && window.App.updateLineCount) {
            window.App.updateLineCount(totalLines, result.lines.length);
        }
    },

    renderLine(lineInfo) {
        const isActive = lineInfo.index === this.activeLine;
        const isSelected = this.selectedLines.has(lineInfo.index);
        const highlightRange = this.getHighlightedRange();
        const isHighlighted = highlightRange.has(lineInfo.index);

        let lineClasses = 'output-line';
        if (lineInfo.isContext) lineClasses += ' line-context';
        if (isActive) lineClasses += ' line-active';
        if (isSelected) lineClasses += ' line-selected';
        if (isHighlighted && !isActive) lineClasses += ' line-highlighted';

        let contentHtml = "";
        let currentIndex = 0;

        if (lineInfo.matches && lineInfo.matches.length > 0) {
            lineInfo.matches.forEach(match => {
                if (match.start < currentIndex) return;

                if (match.start > currentIndex) {
                    contentHtml += this.escapeHtml(lineInfo.content.substring(currentIndex, match.start));
                }

                const matchText = lineInfo.content.substring(match.start, match.end);

                let classes = `regex-match match-${match.patternIndex % 4}`;
                if (match.isPending) classes += " match-pending";

                contentHtml += `<span class="${classes}">${this.escapeHtml(matchText)}</span>`;

                currentIndex = match.end;
            });
        }

        if (currentIndex < lineInfo.content.length) {
            contentHtml += this.escapeHtml(lineInfo.content.substring(currentIndex));
        }

        const selIndicator = isSelected ? '<span class="selection-indicator"></span>' : '';

        return `<div class="${lineClasses}" data-line="${lineInfo.index}">${selIndicator}<span class="line-number">${lineInfo.index}</span><span class="line-content">${contentHtml}</span></div>`;
    },

    escapeHtml(text) {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
};

window.Viewer = Viewer;
