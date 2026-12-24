/**
 * Extra checks: "new contact" trigger combined with a tag condition, and
 * removal of the form and page left by this run of e2e.js.
 *
 * Usage: WP_PASS=... node e2e-extra.js <form-id> <page-id>
 */
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const stamp = String( Date.now() );
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const mailCount = async ( query ) => ( await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) ) ).json() ).messages.length;

( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const status = await page.evaluate( async ( a ) => {
		const post = async ( path, body ) => ( await ( await fetch( '/wp-json/leadloop/v1/' + path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( body ) } ) ).json() );
		const form = await post( 'forms/0', { title: 'QA throwaway extra ' + a.stamp, fields: [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' } ], settings: { notify_enabled: false, contact_tags: 'QA Extra ' + a.stamp } } );
		await post( 'workflows/0', { title: 'QA wf extra ' + a.stamp, enabled: true, trigger: { type: 'contact_created' }, steps: [
			{ type: 'condition', rule: 'has_tag', tag: 'QA Extra ' + a.stamp },
			{ type: 'send_email', to: 'custom', to_address: 'extra' + a.stamp + '@example.com', subject: 'Has tag', message: 'x' },
		] } );
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return ( await fetch( '/wp-json/leadloop/v1/submit/' + form.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: { text_1: 'Extra Person', email_1: 'qa.extra' + a.stamp + '@example.com' } } ) } ) ).status;
	}, { nonce, stamp } );
	check( 'submission accepted', status === 200, status );
	const count = await mailCount( 'to:extra' + stamp + '@example.com' );
	check( '"new contact" workflow sees the tags the form adds (condition on a form tag passes)', count === 1, count + ' emails' );

	// Clean up this script's data.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const wfRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf extra' } );
	while ( ( await wfRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), wfRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop-contacts&s=' + stamp ), { waitUntil: 'load' } );
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const tagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: stamp } );
	while ( ( await tagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), tagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}

	// Remove the throwaway form, plus the form and page this run of e2e.js left behind.
	const formId = Number( process.argv[ 2 ] );
	const pageId = Number( process.argv[ 3 ] );
	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const extraRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway extra' } );
	while ( ( await extraRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), extraRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => { console.log( results.join( '\n' ) ); console.error( 'SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 10 ).join( '\n' ) ); process.exit( 2 ); } );
