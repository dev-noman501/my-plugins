// Shared helpers for the wp-admin QA scripts: browser launch and login.
const { chromium } = require( 'playwright' );

// Site address, admin user and password come from the environment so nothing site-specific is stored here.
const SITE = ( process.env.WP_SITE || '' ).replace( /\/$/, '' );
const USER = process.env.WP_USER || 'admin';

if ( ! SITE || ! process.env.WP_PASS ) {
	throw new Error( 'Set WP_SITE and WP_PASS (and WP_USER if it is not "admin") before running the site tests.' );
}

async function launch( viewport ) {
	const browser = await chromium.launch( { channel: 'chrome', headless: true } );
	const context = await browser.newContext( { viewport: viewport || { width: 1440, height: 900 } } );
	const page = await context.newPage();
	const problems = [];

	page.on( 'pageerror', ( error ) => problems.push( 'pageerror: ' + error.message ) );
	page.on( 'console', ( message ) => {
		if ( message.type() === 'error' ) {
			problems.push( 'console: ' + message.text() );
		}
	} );

	return { browser, context, page, problems };
}

async function login( page ) {
	await page.goto( SITE + '/wp-login.php', { waitUntil: 'domcontentloaded' } );
	await page.fill( '#user_login', USER );
	await page.fill( '#user_pass', process.env.WP_PASS );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'domcontentloaded' } ), page.click( '#wp-submit' ) ] );
	await page.goto( SITE + '/wp-admin/', { waitUntil: 'domcontentloaded' } );

	if ( ! page.url().includes( '/wp-admin' ) || page.url().includes( 'wp-login' ) ) {
		throw new Error( 'Login failed, landed on ' + page.url() );
	}
}

module.exports = { SITE, launch, login };
