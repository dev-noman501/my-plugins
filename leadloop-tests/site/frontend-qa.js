/**
 * Front-end form QA in headless Chrome.
 *
 * Serves the form rendered by the plugin's real renderer from a fake origin,
 * and answers the submit endpoint with the plugin's real validator (via PHP CLI).
 *
 * Usage: node frontend-qa.js <plugin-dir> <php-exe>
 */
const { chromium } = require( 'playwright' );
const { execFileSync } = require( 'child_process' );
const fs = require( 'fs' );
const path = require( 'path' );

const pluginDir = process.argv[ 2 ];
const phpExe = process.argv[ 3 ];
const env = Object.assign( {}, process.env, { LEADLOOP_DIR: pluginDir } );
const origin = 'http://qa.test';
const results = [];
let lastSubmission = null;
let tokenRequests = 0;
let rejectNextNonce = false;

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || ! detail ? '' : '  -> ' + detail ) );
}

function runPhp( script, input ) {
	return execFileSync( phpExe, [ path.join( __dirname, script ) ], { env, input: input || '' } ).toString();
}

async function openForm( browser, viewport ) {
	const context = await browser.newContext( { viewport } );
	const page = await context.newPage();
	const problems = [];

	page.on( 'pageerror', ( error ) => problems.push( error.message ) );
	page.on( 'console', ( message ) => message.type() === 'error' && problems.push( message.text() ) );

	await page.route( origin + '/**', ( route ) => {
		const url = new URL( route.request().url() );

		if ( url.pathname === '/' ) {
			return route.fulfill( { contentType: 'text/html', body: runPhp( 'render-form.php' ) } );
		}
		if ( url.pathname.startsWith( '/plugin/' ) ) {
			const file = path.join( pluginDir, url.pathname.replace( '/plugin/', '' ) );
			return route.fulfill( { contentType: file.endsWith( '.css' ) ? 'text/css' : 'text/javascript', body: fs.readFileSync( file ) } );
		}
		if ( url.pathname.endsWith( '/token' ) ) {
			tokenRequests++;
			return route.fulfill( { contentType: 'application/json', body: JSON.stringify( { nonce: 'nonce-' + tokenRequests } ) } );
		}
		if ( url.pathname.endsWith( '/submit/7' ) ) {
			lastSubmission = JSON.parse( route.request().postData() );
			if ( rejectNextNonce ) {
				rejectNextNonce = false;
				return route.fulfill( { status: 403, contentType: 'application/json', body: JSON.stringify( { code: 'leadloop_invalid_token', message: 'Your session expired. Please try again.' } ) } );
			}
			const answer = JSON.parse( runPhp( 'validate.php', JSON.stringify( lastSubmission ) ) );
			lastSubmission.serverEntry = answer.entry;
			return route.fulfill( { status: answer.status, contentType: 'application/json', body: JSON.stringify( answer.body ) } );
		}
		return route.fulfill( { status: 404, body: 'not found' } );
	} );

	await page.goto( origin + '/' );
	return { context, page, problems };
}

( async () => {
	const browser = await chromium.launch( { channel: 'chrome', headless: true } );

	// Desktop.
	let { context, page, problems } = await openForm( browser, { width: 1280, height: 900 } );
	const total = page.locator( '[data-field-id="total"] .leadloop-calculation' );

	// Many themes style bare inputs with a fixed height and their own padding and radius.
	const themeStyle = await page.addStyleTag( { content: 'input[type="text"], input[type="email"], select, textarea { height: 40px; padding: 12px 16px; line-height: 24px; border-radius: 4px; } .theme button { background-color: rgb(1, 2, 3); border-radius: 4px; } .theme button:hover, .theme button:focus { background-color: rgb(4, 5, 6); }' } );
	const themed = await page.evaluate( () => [ '[name="first_name"]', '[name="service"]' ].map( ( selector ) => {
		const element = document.querySelector( selector );
		const style = getComputedStyle( element );
		const room = element.clientHeight - parseFloat( style.paddingTop ) - parseFloat( style.paddingBottom );
		return { room, line: parseFloat( style.lineHeight ), radius: style.borderRadius, height: element.offsetHeight };
	} ) );
	check( 'theme height does not cut off field text', themed.every( ( item ) => item.room >= item.line - 1 ), JSON.stringify( themed ) );
	check( 'theme radius does not replace the form radius', themed.every( ( item ) => item.radius !== '4px' ), JSON.stringify( themed ) );
	check( 'text field and dropdown have the same height', Math.abs( themed[ 0 ].height - themed[ 1 ].height ) <= 1, JSON.stringify( themed ) );
	const buttonStyle = () => page.evaluate( () => {
		const style = getComputedStyle( document.querySelector( '.leadloop-submit' ) );
		return style.backgroundColor + ' ' + style.borderRadius;
	} );
	const ownButton = await buttonStyle();
	await page.evaluate( () => document.body.classList.add( 'theme' ) );
	const themedButton = await buttonStyle();
	await page.hover( '.leadloop-submit' );
	const hoveredButton = await buttonStyle();
	check( 'theme button style does not replace the form style', ownButton === themedButton && ownButton === hoveredButton, [ ownButton, themedButton, hoveredButton ].join( ' | ' ) );
	await page.mouse.move( 0, 0 );
	await page.evaluate( () => document.body.classList.remove( 'theme' ) );
	await themeStyle.evaluate( ( element ) => element.remove() );

	check( 'renders 10 fields', ( await page.locator( '.leadloop-field' ).count() ) === 10 );
	check( 'initial total uses default rooms, no service', ( await total.textContent() ) === '$0.00', await total.textContent() );

	const firstBox = await page.locator( '[data-field-id="first_name"]' ).boundingBox();
	const emailBox = await page.locator( '[data-field-id="email"]' ).boundingBox();
	check( 'half-width fields sit side by side on desktop', Math.abs( firstBox.y - emailBox.y ) < 2 && emailBox.x > firstBox.x + firstBox.width - 1 );

	await page.screenshot( { path: path.join( __dirname, 'form-desktop-empty.png' ), fullPage: true } );

	// Empty submit -> server-side required errors.
	await page.fill( '[name="rooms"]', '' );
	await page.click( '.leadloop-submit' );
	await page.waitForSelector( '.leadloop-message.is-error' );
	check( 'empty submit shows required error on first name', ( await page.locator( '[data-field-id="first_name"] .leadloop-error' ).textContent() ) === 'This field is required.' );
	check( 'empty submit shows required error on service', ( await page.locator( '[data-field-id="service"] .leadloop-error' ).isVisible() ) );
	check( 'optional phone has no error', ! ( await page.locator( '[data-field-id="phone"] .leadloop-error' ).isVisible() ) );
	check( 'form-level message asks to fix fields', ( await page.locator( '.leadloop-message' ).textContent() ) === 'Please correct the highlighted fields.' );
	check( 'focus moves to first invalid field', await page.evaluate( () => document.activeElement.name === 'first_name' ) );
	check( 'invalid control has aria-invalid', ( await page.locator( '[name="first_name"]' ).getAttribute( 'aria-invalid' ) ) === 'true' );
	check( 'button re-enabled with original label', ( await page.locator( '.leadloop-submit' ).textContent() ) === 'Get my quote' && ! ( await page.locator( '.leadloop-submit' ).isDisabled() ) );
	await page.screenshot( { path: path.join( __dirname, 'form-desktop-errors.png' ), fullPage: true } );

	// Invalid values.
	await page.fill( '[name="first_name"]', 'Jane' );
	check( 'typing in a field clears its error right away', ! ( await page.locator( '[data-field-id="first_name"] .leadloop-error' ).isVisible() ) && ! ( await page.locator( '[data-field-id="first_name"]' ).getAttribute( 'class' ) ).includes( 'has-error' ) );
	check( 'other fields keep their errors', await page.locator( '[data-field-id="service"] .leadloop-error' ).isVisible() );
	await page.fill( '[name="email"]', 'not-an-email' );
	await page.fill( '[name="phone"]', 'abc' );
	await page.fill( '[name="rooms"]', '50' );
	await page.selectOption( '[name="service"]', 'Deep clean' );
	await page.click( '.leadloop-submit' );
	await page.waitForFunction( () => document.querySelector( '[data-field-id="email"] .leadloop-error' ).textContent === 'Please enter a valid email address.' );
	check( 'invalid email rejected', ( await page.locator( '[data-field-id="email"] .leadloop-error' ).textContent() ) === 'Please enter a valid email address.' );
	check( 'invalid phone rejected', ( await page.locator( '[data-field-id="phone"] .leadloop-error' ).textContent() ) === 'Please enter a valid phone number.' );
	check( 'rooms above max rejected', ( await page.locator( '[data-field-id="rooms"] .leadloop-error' ).textContent() ) === 'Please enter a number of 20 or less.' );
	check( 'fixed field error is cleared', ! ( await page.locator( '[data-field-id="first_name"] .leadloop-error' ).isVisible() ) );

	// Live calculation.
	await page.fill( '[name="rooms"]', '3' );
	check( 'total = rooms * service', ( await total.textContent() ) === '$225.00', await total.textContent() );
	await page.check( 'input[name="extras"][value="Inside oven"]' );
	await page.check( 'input[name="extras"][value="Windows"]' );
	check( 'total adds checked extras', ( await total.textContent() ) === '$280.50', await total.textContent() );
	await page.selectOption( '[name="service"]', 'Standard clean' );
	check( 'total follows dropdown change', ( await total.textContent() ) === '$175.50', await total.textContent() );
	await page.uncheck( 'input[name="extras"][value="Windows"]' );
	check( 'total drops when extra unchecked', ( await total.textContent() ) === '$145.00', await total.textContent() );

	// Valid submit, with the first nonce rejected to exercise the retry.
	await page.fill( '[name="email"]', 'jane@example.com' );
	await page.fill( '[name="phone"]', '+1 (555) 010-2000' );
	await page.check( 'input[name="frequency"][value="Weekly"]' );
	await page.fill( '[name="visit_date"]', '2027-01-15' );
	await page.fill( '[name="notes"]', 'Two cats.\nPlease ring the bell.' );
	rejectNextNonce = true;
	const tokensBefore = tokenRequests;
	await page.click( '.leadloop-submit' );
	await page.waitForSelector( '.leadloop-message.is-success' );
	check( 'expired nonce is retried once with a new token', tokenRequests === tokensBefore + 2, 'token requests: ' + ( tokenRequests - tokensBefore ) );
	check( 'success message shown', ( await page.locator( '.leadloop-message' ).textContent() ) === 'Thank you!\nWe will be in touch soon.' );
	check( 'fields and button hidden after success', ! ( await page.locator( '.leadloop-fields' ).isVisible() ) && ! ( await page.locator( '.leadloop-submit' ).isVisible() ) );
	check( 'payload carries honeypot empty + page url', lastSubmission.website === '' && lastSubmission.page_url === origin + '/' );
	check( 'payload sends checkbox as array', Array.isArray( lastSubmission.fields.extras ) && lastSubmission.fields.extras.join() === 'Inside oven' );
	check( 'payload does not send the calculation', ! ( 'total' in lastSubmission.fields ) );

	const serverTotal = lastSubmission.serverEntry.filter( ( answer ) => answer.id === 'total' )[ 0 ].value;
	check( 'server total matches what the visitor saw', serverTotal === '$145.00', serverTotal );
	await page.screenshot( { path: path.join( __dirname, 'form-desktop-success.png' ), fullPage: true } );
	check( 'no console or page errors (desktop)', problems.filter( ( text ) => ! /status of 4\d\d/.test( text ) ).length === 0, problems.join( ' | ' ) );
	await context.close();

	// Keyboard only.
	( { context, page, problems } = await openForm( browser, { width: 1280, height: 900 } ) );
	await page.keyboard.press( 'Tab' );
	check( 'first Tab lands on first field, not the honeypot', await page.evaluate( () => document.activeElement.name === 'first_name' ) );
	const tabOrder = [];
	for ( let step = 0; step < 20; step++ ) {
		tabOrder.push( await page.evaluate( () => document.activeElement.name || document.activeElement.className ) );
		await page.keyboard.press( 'Tab' );
	}
	check( 'honeypot is never focused by Tab', ! tabOrder.includes( 'leadloop_website' ), tabOrder.join( ',' ) );
	check( 'Tab reaches the submit button', tabOrder.includes( 'leadloop-submit' ), tabOrder.join( ',' ) );
	const honeypotBox = await page.locator( '.leadloop-hp' ).boundingBox();
	check( 'honeypot is off screen', honeypotBox.x + honeypotBox.width < 0 );
	await context.close();

	// Responsive widths.
	for ( const width of [ 1024, 768, 390, 320 ] ) {
		( { context, page, problems } = await openForm( browser, { width, height: 800 } ) );
		const overflow = await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth );
		check( 'no horizontal overflow at ' + width + 'px', overflow <= 0, 'overflow ' + overflow + 'px' );

		const first = await page.locator( '[data-field-id="first_name"]' ).boundingBox();
		const email = await page.locator( '[data-field-id="email"]' ).boundingBox();
		const stacked = email.y > first.y + first.height - 1;
		check( 'half fields ' + ( width <= 600 ? 'stack' : 'stay side by side' ) + ' at ' + width + 'px', width <= 600 ? stacked : ! stacked );
		await page.screenshot( { path: path.join( __dirname, 'form-' + width + '.png' ), fullPage: true } );
		await context.close();
	}

	await browser.close();
	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR', error );
	process.exit( 2 );
} );
