
// Mock window object
global.window = {};

// Load the regex engine
const fs = require('fs');
const regexJs = fs.readFileSync('../web/js/regex.js', 'utf8');
eval(regexJs);

const RegexEngine = global.window.RegexEngine;

// Test Data
const text = `user1 1234 Feb12 python script.py
root 5678 Feb12 python daemon.py
user1 9012 Feb13 python script.py
user1 3456 Feb12 bash shell.sh`;

console.log("--- Layered Filtering Tests ---");

// Test 1: Single Include (Baseline)
const res1 = RegexEngine.filterLines(text, ['python'], [], false);
if (res1.lines.length !== 3) console.error(`Test 1 Failed: Expected 3 lines, got ${res1.lines.length}`);
else console.log("Test 1 Passed: Single include works");

// Test 2: Double Include (Layered AND)
const res2 = RegexEngine.filterLines(text, ['python', 'user1'], [], false);
if (res2.lines.length !== 2) console.error(`Test 2 Failed: Expected 2 lines, got ${res2.lines.length}`);
else console.log("Test 2 Passed: Double include works (python AND user1)");

// Test 3: Triple Include (Layered AND)
const res3 = RegexEngine.filterLines(text, ['python', 'user1', 'Feb12'], [], false);
if (res3.lines.length !== 1) console.error(`Test 3 Failed: Expected 1 line, got ${res3.lines.length}`);
else console.log("Test 3 Passed: Triple include works (python AND user1 AND Feb12)");

// Test 4: Include + Exclude (Layered)
const res4 = RegexEngine.filterLines(text, ['python', 'user1'], ['Feb13'], false);
if (res4.lines.length !== 1) console.error(`Test 4 Failed: Expected 1 line, got ${res4.lines.length}`);
else console.log("Test 4 Passed: Include AND Include AND NOT Exclude works");

// Test 5: No matches (Layered)
const res5 = RegexEngine.filterLines(text, ['python', 'bash'], [], false);
if (res5.lines.length !== 0) console.error(`Test 5 Failed: Expected 0 lines, got ${res5.lines.length}`);
else console.log("Test 5 Passed: No lines match both python AND bash");

// Test 6: Highlighting still works for all patterns
const res6 = RegexEngine.filterLines(text, ['python', 'user1'], [], false);
const firstLine = res6.lines[0];
// Matches for 'python' and 'user1'
const hasUser1 = firstLine.matches.some(m => firstLine.content.substring(m.start, m.end) === 'user1');
const hasPython = firstLine.matches.some(m => firstLine.content.substring(m.start, m.end) === 'python');
if (!hasUser1 || !hasPython) console.error("Test 6 Failed: Missing highlights for one or more patterns");
else console.log("Test 6 Passed: Highlighting works for all layered patterns");
