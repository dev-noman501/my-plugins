/**
 * Rate limit QA on the real site, using a throwaway form that is deleted at the end.
 *
 * Usage: WP_PASS=... node e2e-ratelimit.js
 */
const { SITE, launch, login } = require( './lib' );

const results = [];

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

( async () => {
	const { browser, page } = await launch();

	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-builder', { waitUntil: 'load' } );
	const restNonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const outcome = await page.evaluate( async ( nonce ) => {
		const makeForm = async ( title ) => ( await ( await fetch( '/wp-json/leadloop/v1/forms/0', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
			body: JSON.stringify( { title, fields: [ { id: 'text_1', type: 'text', label: 'Name', required: true } ], settings: { notify_enabled: false } } ),
		} ) ).json() ).id;
		const submit = async ( formId, fields ) => {
			const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
			const response = await fetch( '/wp-json/leadloop/v1/submit/' + formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields } ) } );
			return { status: response.status, body: await response.json() };
		};

		const formA = await makeForm( 'QA throwaway rate A' );
		const formB = await makeForm( 'QA throwaway rate B' );
		const statuses = [];
		let blocked = null;

		// Two invalid attempts first: they must not use up the allowance.
		statuses.push( ( await submit( formA, {} ) ).status, ( await submit( formA, {} ) ).status );
		for ( let attempt = 1; attempt <= 6; attempt++ ) {
			const answer = await submit( formA, { text_1: 'Rate test ' + attempt } );
			statuses.push( answer.status );
			blocked = answer;
		}

		return { formA, formB, statuses, blocked: blocked.body, otherForm: ( await submit( formB, { text_1: 'Other form' } ) ).status };
	}, restNonce );

	check( 'both throwaway forms created', outcome.formA > 0 && outcome.formB > 0, JSON.stringify( outcome ) );
	check( 'invalid attempts are not counted, 5 valid ones pass, the 6th is blocked', outcome.statuses.join() === '422,422,200,200,200,200,200,429', outcome.statuses.join() );
	check( 'blocked response explains what to do', outcome.blocked.code === 'leadloop_rate_limited' && /wait a few minutes/.test( outcome.blocked.message ), JSON.stringify( outcome.blocked ) );
	check( 'the limit is per form: another form still accepts', outcome.otherForm === 200, outcome.otherForm );

	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-submissions&form_id=' + outcome.formA, { waitUntil: 'load' } );
	check( 'exactly 5 submissions stored for the limited form', ( await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count() ) === 5 );

	// Clean up.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	const throwawayRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway rate' } );
	while ( ( await throwawayRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), throwawayRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'throwaway forms removed', ( await throwawayRows.count() ) === 0 );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) );
	process.exit( 2 );
} );
