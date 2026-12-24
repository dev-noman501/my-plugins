/**
 * Runs the shared formula and result-format cases against the front-end script.
 *
 * Usage: node formula-test.js <plugin-dir>
 */
const fs = require( 'fs' );
const path = require( 'path' );

const source = fs.readFileSync( path.join( process.argv[ 2 ], 'assets/js/frontend.js' ), 'utf8' );
const start = source.indexOf( 'function evaluateFormula' );
const end = source.indexOf( '/**', start );
const evaluateFormula = new Function( source.slice( start, end ) + '\nreturn evaluateFormula;' )();
const formatStart = source.indexOf( 'function formatResult' );
const formatResult = new Function( source.slice( formatStart, source.indexOf( '/**', formatStart ) ) + '\nreturn formatResult;' )();

const cases = JSON.parse( fs.readFileSync( path.join( __dirname, 'formula-cases.json' ), 'utf8' ) );
let failures = 0;

cases.forEach( ( testCase ) => {
	const result = evaluateFormula( testCase.formula, testCase.numbers );
	const actual = result === null ? null : Math.round( result * 1e6 ) / 1e6;
	const ok = actual === testCase.expected;
	if ( ! ok ) {
		failures++;
	}
	console.log( ( ok ? 'PASS' : 'FAIL' ) + '  js calc: ' + JSON.stringify( testCase.formula ) + ( ok ? '' : '  got ' + actual + ' expected ' + testCase.expected ) );
} );

// The same cases are checked against PHP number_format() in backend-test.php.
JSON.parse( fs.readFileSync( path.join( __dirname, 'format-cases.json' ), 'utf8' ) ).forEach( ( testCase ) => {
	const actual = formatResult( testCase.value, testCase.decimals );
	const ok = actual === testCase.expected;
	if ( ! ok ) {
		failures++;
	}
	console.log( ( ok ? 'PASS' : 'FAIL' ) + '  js format: ' + testCase.value + ' with ' + testCase.decimals + ' decimals' + ( ok ? '' : '  got ' + actual + ' expected ' + testCase.expected ) );
} );

console.log( failures ? '\n' + failures + ' FAILED' : '\nALL PASSED' );
process.exit( failures ? 1 : 0 );
