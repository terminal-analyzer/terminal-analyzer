
const Diff = {
    // Returns array of objects:
    // { type: 'same'|'add'|'del'|'change', content: string, subDiff: [] }
    // 'change' happens when we detect a del + add sequence.
    compute(text1, text2) {
        // Robustness guards
        if (typeof text1 !== 'string') text1 = "";
        if (typeof text2 !== 'string') text2 = "";

        const lines1 = text1.split('\n');
        const lines2 = text2.split('\n');
        const matrix = this.lcsMatrix(lines1, lines2);
        const rawDiff = this.backtrack(matrix, lines1, lines2);

        // Post-process for refinement
        const refined = [];
        for (let i = 0; i < rawDiff.length; i++) {
            const curr = rawDiff[i];
            const next = rawDiff[i + 1];

            // Heuristic: If we have DEL immediately followed by ADD, treat as CHANGE for word-level check
            if (curr.type === 'del' && next && next.type === 'add') {
                // Compute word diff
                const words1 = this.tokenize(curr.content);
                const words2 = this.tokenize(next.content);
                const wMatrix = this.lcsMatrix(words1, words2);
                const wDiff = this.backtrack(wMatrix, words1, words2);

                refined.push({
                    type: 'change',
                    oldContent: curr.content,
                    newContent: next.content,
                    subDiff: wDiff
                });
                i++; // Skip next
            } else {
                refined.push(curr);
            }
        }
        return refined;
    },

    tokenize(text) {
        // Split by word boundaries but keep delimiters?
        // Simple regex split for now: words and non-words.
        // Or just split by space?
        // Let's try to be smart: split by (\s+|[^\s\w]+)
        // Actually, just split by chars if needed? No, too granular.
        // Split by word boundaries:
        return text.split(/([^\w\s]|\s+)/).filter(s => s.length > 0);
    },

    lcsMatrix(a, b) {
        const m = a.length;
        const n = b.length;
        const dp = Array(m + 1).fill().map(() => Array(n + 1).fill(0));

        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                if (a[i - 1] === b[j - 1]) {
                    dp[i][j] = dp[i - 1][j - 1] + 1;
                } else {
                    dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
                }
            }
        }
        return dp;
    },

    backtrack(dp, a, b) {
        let i = a.length;
        let j = b.length;
        const diff = [];

        while (i > 0 && j > 0) {
            if (a[i - 1] === b[j - 1]) {
                diff.unshift({ type: 'same', content: a[i - 1] });
                i--;
                j--;
            } else if (dp[i - 1][j] > dp[i][j - 1]) {
                diff.unshift({ type: 'del', content: a[i - 1] });
                i--;
            } else {
                diff.unshift({ type: 'add', content: b[j - 1] });
                j--;
            }
        }

        while (i > 0) {
            diff.unshift({ type: 'del', content: a[i - 1] });
            i--;
        }

        while (j > 0) {
            diff.unshift({ type: 'add', content: b[j - 1] });
            j--;
        }

        return diff;
    },

    // Word-level diff helper?
    // Could implemented later for Phase 4 polish.
};

window.Diff = Diff;
