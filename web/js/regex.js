
const RegexEngine = {
    /**
     * Compile a pattern string into a RegExp
     * @param {string} pattern - The regex pattern string
     * @param {boolean} caseSensitive - Whether to match case sensitively
     * @returns {RegExp|null} The compiled RegExp or null if invalid
     */
    compile(pattern, caseSensitive = false, global = true) {
        try {
            return new RegExp(pattern, (caseSensitive ? '' : 'i') + (global ? 'g' : ''));
        } catch (e) {
            return null;
        }
    },

    /**
     * Check if a pattern is valid
     * @param {string} pattern
     * @returns {boolean}
     */
    isValid(pattern) {
        try {
            new RegExp(pattern);
            return true;
        } catch (e) {
            return false;
        }
    },

    /**
     * Filter text based on include and exclude patterns in LINE mode.
     *
     * @param {string} text - The full output text
     * @param {string[]} includePatterns - Array of regex pattern strings
     * @param {string[]} excludePatterns - Array of regex pattern strings
     * @param {boolean} caseSensitive
     * @param {number} contextLines - Number of context lines above/below each match
     * @returns {object} { lines: LineInfo[], matchStats: number }
     */
    filterLines(text, includePatterns = [], excludePatterns = [], caseSensitive, contextLines = 0) {
        if (!text) return { lines: [], matchStats: 0 };

        const rawLines = text.split('\n');

        // Compile regexes
        const includes = includePatterns
            .map(p => ({
                test: this.compile(p, caseSensitive, false),
                exec: this.compile(p, caseSensitive, true)
            }))
            .filter(r => r.test !== null);

        const excludes = excludePatterns
            .map(p => this.compile(p, caseSensitive, false))
            .filter(r => r !== null);

        // First pass: find directly matched lines
        const matchedLineMap = new Map();
        let matchCount = 0;

        rawLines.forEach((line, index) => {
            let includeMatch = true;
            if (includes.length > 0) {
                includeMatch = includes.every(r => r.test.test(line));
            }

            if (!includeMatch) return;

            let excludeMatch = false;
            if (excludes.length > 0) {
                excludeMatch = excludes.some(regex => regex.test(line));
            }
            if (excludeMatch) return;

            // Compute highlights
            const matches = [];
            if (includes.length > 0) {
                includes.forEach((r, patternIdx) => {
                    const regex = r.exec;
                    regex.lastIndex = 0;
                    let match;
                    while ((match = regex.exec(line)) !== null) {
                        matches.push({
                            start: match.index,
                            end: match.index + match[0].length,
                            patternIndex: patternIdx
                        });
                        if (match[0].length === 0) break;
                    }
                });
            }

            matches.sort((a, b) => a.start - b.start);
            matchedLineMap.set(index, { matches });
            matchCount++;
        });

        // Second pass: expand with context lines
        const contextSet = new Set();
        if (contextLines > 0 && includes.length > 0) {
            for (const idx of matchedLineMap.keys()) {
                for (let c = idx - contextLines; c <= idx + contextLines; c++) {
                    if (c >= 0 && c < rawLines.length && !matchedLineMap.has(c)) {
                        contextSet.add(c);
                    }
                }
            }
        }

        // Build output
        let filteredLines;
        if (includes.length === 0 && excludes.length === 0) {
            // No filters — show all lines
            filteredLines = rawLines.map((line, index) => ({
                index: index + 1,
                content: line,
                matches: [],
                isContext: false
            }));
        } else {
            const allIndices = [...matchedLineMap.keys(), ...contextSet].sort((a, b) => a - b);
            filteredLines = allIndices.map(idx => ({
                index: idx + 1,
                content: rawLines[idx],
                matches: matchedLineMap.get(idx)?.matches || [],
                isContext: contextSet.has(idx)
            }));
        }

        return { lines: filteredLines, matchStats: matchCount };
    }
};

window.RegexEngine = RegexEngine;
