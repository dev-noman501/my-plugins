/**
 * Uninstall cycle on the real site: create data, deactivate, delete the plugin
 * from the Plugins screen, restore the folder from a backup, activate and check
 * that no old data came back.
 *
 * Usage: WP_PASS=... node e2e-uninstall.js <plugin-dir> <backup-dir>
 */
const fs = require( 'fs' );
const { SITE, launch, login } = require( './lib' );

const pluginDir = process.argv[ 2 ];
const backupDir = process.argv[ 3 ];
const stamp = String( Date.now() );
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const phpNoise = async ( page ) => /(<b>(Warning|Notice|Deprecated|Fatal error)<\/b>|There has been a critical error|WordPress database error)/.test( await page.content() );
const rowSelector = 'tr[data-plugin="leadloop/leadloop.php"]';

( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const made = await page.evaluate( async ( a ) => {
		const post = async ( route, body ) => ( await ( await fetch( '/wp-json/leadloop/v1/' + route, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( body ) } ) ).json() );
		const form = await post( 'forms/0', { title: 'QA throwaway uninstall ' + a.stamp, fields: [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' } ], settings: { notify_enabled: false, contact_tags: 'QA Uninstall ' + a.stamp } } );
		const workflow = await post( 'workflows/0', { title: 'QA wf uninstall ' + a.stamp, enabled: true, trigger: { type: 'form_submitted', form_id: form.id }, steps: [ { type: 'wait', amount: 5, unit: 'days' } ] } );
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		const status = ( await fetch( '/wp-json/leadloop/v1/submit/' + form.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: { text_1: 'Uninstall Person', email_1: 'qa.uninstall' + a.stamp + '@example.com' } } ) } ) ).status;
		return { formId: form.id, workflowId: workflow.id, status };
	}, { nonce, stamp } );
	check( 'data created before uninstall (form, workflow, submission, contact, tag, waiting run)', made.formId > 0 && made.workflowId > 0 && made.status === 200, JSON.stringify( made ) );

	// Deactivate.
	await page.goto( SITE + '/wp-admin/plugins.php', { waitUntil: 'load' } );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( rowSelector + ' .deactivate a' ).click() ] );
	check( 'plugin deactivates without errors', ! ( await phpNoise( page ) ) && ( await page.locator( rowSelector + ' .activate a' ).count() ) === 1 );
	const offStatus = await page.evaluate( async () => ( await fetch( '/wp-json/leadloop/v1/token' ) ).status );
	check( 'REST routes are gone while deactivated', offStatus === 404, offStatus );
	const home = await page.goto( SITE + '/', { waitUntil: 'load' } );
	check( 'site front page still loads while deactivated', home.status() === 200 && ! ( await phpNoise( page ) ), home.status() );

	// Delete (runs uninstall.php).
	await page.goto( SITE + '/wp-admin/plugins.php', { waitUntil: 'load' } );
	await page.locator( rowSelector + ' .delete a' ).click();
	await page.waitForFunction( ( selector ) => {
		const row = document.querySelector( selector );
		return ! row || /deleted/i.test( row.textContent );
	}, rowSelector, { timeout: 60000 } );
	await page.waitForTimeout( 1500 );
	check( 'plugin folder is removed by Delete', ! fs.existsSync( pluginDir ), fs.existsSync( pluginDir ) );
	await page.goto( SITE + '/wp-admin/plugins.php', { waitUntil: 'load' } );
	check( 'plugins screen has no LeadLoop row and no errors after delete', ( await page.locator( rowSelector ).count() ) === 0 && ! ( await phpNoise( page ) ) );
	const leftovers = await page.evaluate( async ( a ) => {
		const get = async ( type, id ) => ( await fetch( '/wp-json/wp/v2/' + type + '/' + id, { credentials: 'same-origin' } ) ).status;
		return [ await get( 'posts', a.formId ), await get( 'posts', a.workflowId ) ];
	}, made );

	// Restore the folder and activate again.
	fs.cpSync( backupDir, pluginDir, { recursive: true } );
	await page.goto( SITE + '/wp-admin/plugins.php', { waitUntil: 'load' } );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( rowSelector + ' .activate a' ).click() ] );
	check( 'plugin activates again without errors', ! ( await phpNoise( page ) ) && ( await page.locator( rowSelector + ' .deactivate a' ).count() ) === 1 );

	const counts = {};
	for ( const [ slug, selector ] of [ [ 'leadloop', '.leadloop-table tbody tr' ], [ 'leadloop-submissions', '.wp-list-table tbody tr:not(.no-items)' ], [ 'leadloop-contacts', '.wp-list-table tbody tr:not(.no-items)' ], [ 'leadloop-tags', '.leadloop-table tbody tr' ], [ 'leadloop-workflows', 'tr.leadloop-workflow-row' ] ] ) {
		await page.goto( admin( slug ), { waitUntil: 'load' } );
		counts[ slug ] = ( await phpNoise( page ) ) ? 'ERROR' : await page.locator( selector ).count();
	}
	check( 'after reinstall every screen loads and is empty: forms, submissions, contacts, tags, workflows', Object.values( counts ).every( ( value ) => value === 0 ), JSON.stringify( counts ) );
	await page.goto( admin( 'leadloop-workflows&activity=' + made.workflowId ), { waitUntil: 'load' } );
	check( 'old workflow and its runs are gone', ! ( await phpNoise( page ) ) && ( await page.locator( 'tr.leadloop-run-row' ).count() ) === 0 );

	// The fresh install works.
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const freshNonce = await page.evaluate( () => window.leadloopBuilder.nonce );
	const fresh = await page.evaluate( async ( a ) => {
		const form = await ( await fetch( '/wp-json/leadloop/v1/forms/0', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( { title: 'QA throwaway fresh ' + a.stamp, fields: [ { id: 'email_1', type: 'email', label: 'Email' } ], settings: { notify_enabled: false } } ) } ) ).json();
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return ( await fetch( '/wp-json/leadloop/v1/submit/' + form.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: { email_1: 'qa.fresh' + a.stamp + '@example.com' } } ) } ) ).status;
	}, { nonce: freshNonce, stamp } );
	check( 'fresh install accepts a submission (tables were created again)', fresh === 200, fresh );
	await page.goto( admin( 'leadloop-contacts' ), { waitUntil: 'load' } );
	check( 'fresh install saved the contact', ( await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count() ) === 1 );

	// Clean up the fresh data.
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const formRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway fresh' } );
	while ( ( await formRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), formRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	console.log( 'old post statuses after uninstall (form, workflow): ' + leftovers.join() );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	if ( ! fs.existsSync( pluginDir ) ) {
		fs.cpSync( backupDir, pluginDir, { recursive: true } );
		console.log( 'plugin folder restored from backup after the error' );
	}
	console.error( 'SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) );
	process.exit( 2 );
} );
