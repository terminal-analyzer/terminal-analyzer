
// Mock window object
global.window = {};

// Load the regex engine
const fs = require('fs');
const regexJs = fs.readFileSync('../web/js/regex.js', 'utf8');
eval(regexJs);

const RegexEngine = global.window.RegexEngine;

// Test Data
const text = `Error: Something went wrong
Info: System starting
Warning: Disk space low
Error: Critical failure`;

// Test 1: Compile
const regex = RegexEngine.compile('Error');
if (!regex || !regex.test('Error')) console.error("Test 1 Failed");
else console.log("Test 1 Passed");

// Test 2: Filter Include
const res1 = RegexEngine.filterLines(text, ['Error'], [], false);
if (res1.lines.length !== 2) console.error(`Test 2 Failed: Expected 2 lines, got ${res1.lines.length}`);
else console.log("Test 2 Passed");

// Test 3: Filter Exclude
const res2 = RegexEngine.filterLines(text, [], ['Info'], false);
if (res2.lines.length !== 3) console.error(`Test 3 Failed: Expected 3 lines, got ${res2.lines.length}`);
else console.log("Test 3 Passed");

// Test 4: Include + Exclude
const res3 = RegexEngine.filterLines(text, ['Error'], ['Critical'], false);
if (res3.lines.length !== 1) console.error(`Test 4 Failed: Expected 1 line, got ${res3.lines.length}`);
else console.log("Test 4 Passed");

// Test 5: Match Highlights
const res4 = RegexEngine.filterLines(text, ['Error'], [], false);
if (res4.lines[0].matches.length !== 1) console.error("Test 5 Failed: Missing match info");
else console.log("Test 5 Passed");
