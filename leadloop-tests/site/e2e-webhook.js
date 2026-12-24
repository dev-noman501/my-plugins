/**
 * Phase 4 QA on the real site: the "Send a webhook" workflow step.
 * A listener inside this script receives the webhooks on port 8080 of the site's host name.
 * Everything created is deleted at the end.
 *
 * Usage: WP_PASS=... node e2e-webhook.js
 */
const http = require( 'http' );
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );

const HOOK_BASE = 'http://' + new URL( SITE ).hostname + ':8080';

const results = [];
const stamp = String( Date.now() );
const short = stamp.slice( -7 );
const mail = 'qa.hook' + stamp + '@example.com';
const tagHook = 'QA Hook ' + stamp;
const received = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const phpNoise = async ( page ) => /(<b>(Warning|Notice|Deprecated|Fatal error)<\/b>|There has been a critical error)/.test( await page.content() );

const server = http.createServer( ( request, response ) => {
	let body = '';
	request.on( 'data', ( chunk ) => ( body += chunk ) );
	request.on( 'end', () => {
		received.push( { url: request.url, method: request.method, type: request.headers[ 'content-type' ], body } );
		response.statusCode = request.url.startsWith( '/fail' ) ? 500 : 200;
		response.end( 'ok' );
	} );
} );

( async () => {
	await new Promise( ( resolve ) => server.listen( 8080, '0.0.0.0', resolve ) );
	const { browser, page, problems } = await launch( { width: 1440, height: 900 } );
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const formId = await page.evaluate( async ( a ) => ( await ( await fetch( '/wp-json/leadloop/v1/forms/0', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( {
		title: 'QA throwaway hook ' + a.stamp,
		fields: [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' }, { id: 'number_1', type: 'number', label: 'Budget' } ],
		settings: { notify_enabled: false, contact_tags: a.tagHook },
	} ) } ) ).json() ).id, { nonce, stamp, tagHook } );

	// Build the workflow in the editor.
	await page.goto( admin( 'leadloop-workflows&workflow=new' ), { waitUntil: 'load' } );
	await page.locator( '.llw-title' ).fill( 'QA wf hook ' + stamp );
	await page.locator( '.llw-trigger-type' ).selectOption( 'form_submitted' );
	await page.locator( '.llw-trigger-form' ).selectOption( String( formId ) );
	const open = page.locator( '.llw-step.is-open' );
	const addHook = async ( url ) => {
		await page.locator( '.llw-add-step' ).click();
		await page.locator( '.llw-menu-item[data-type="webhook"]' ).click();
		if ( url !== undefined ) {
			await open.locator( '.llw-webhook-url' ).fill( url );
		}
	};

	await addHook();
	check( 'webhook step is in the add-step menu and opens with an address field', ( await open.locator( '.llw-webhook-url' ).count() ) === 1 && ( await open.locator( '.llw-step--webhook' ).count() + await page.locator( '.llw-step--webhook.is-open' ).count() ) > 0 );
	check( 'empty address shows a warning', /Add the web address/.test( await open.locator( '.llw-warnings' ).innerText() ) );
	await open.locator( '.llw-webhook-url' ).fill( 'example.com/hook' );
	check( 'address without http(s) shows a warning', /must start with https/.test( await open.locator( '.llw-warnings' ).innerText() ) );
	await open.locator( '.llw-webhook-url' ).fill( HOOK_BASE + '/ok?source=qa' );
	check( 'valid address clears the warning and shows in the card summary', ( await open.locator( '.llw-warnings' ).isHidden() ) && ( await open.locator( '.llw-step-summary' ).innerText() ).includes( ':8080/ok' ) );
	await page.screenshot( { path: path.join( __dirname, 'p4-webhook-step.png' ), fullPage: true } );
	await addHook( HOOK_BASE + '/fail' );
	await addHook( 'http://127.0.0.1:8080/private' );
	await addHook( 'javascript:alert(1)' );
	await page.locator( '.llw-add-step' ).click();
	await page.locator( '.llw-menu-item[data-type="add_tag"]' ).click();
	await open.locator( '.llw-step-tags' ).fill( 'QA After ' + stamp );
	if ( ( await page.locator( '.llw-switch' ).getAttribute( 'aria-checked' ) ) !== 'true' ) {
		await page.locator( '.llw-switch' ).click();
	}
	await page.locator( '.llw-save' ).click();
	await page.locator( '.llw-toast.is-success' ).waitFor( { timeout: 15000 } );
	const workflowId = Number( ( page.url().match( /workflow=(\d+)/ ) || [] )[ 1 ] || 0 );
	await page.reload( { waitUntil: 'load' } );
	const steps = await page.evaluate( () => window.leadloopWorkflow.workflow.steps );
	check( 'saved: 4 webhook steps kept, unsafe javascript: address removed', workflowId > 0 && steps.length === 5 && steps[ 0 ].url === HOOK_BASE + '/ok?source=qa' && steps[ 3 ].type === 'webhook' && steps[ 3 ].url === '', JSON.stringify( steps ) );
	for ( const width of [ 782, 390 ] ) {
		await page.setViewportSize( { width, height: 900 } );
		await page.locator( '.llw-step-item' ).first().locator( '.llw-step-toggle' ).click();
		await page.waitForTimeout( 300 );
		check( 'editor with the webhook step open has no sideways scroll at ' + width + 'px', ( await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth ) ) <= 0 );
		await page.locator( '.llw-step-item' ).first().locator( '.llw-step-toggle' ).click();
	}
	await page.setViewportSize( { width: 1440, height: 900 } );

	// Trigger it.
	const status = await page.evaluate( async ( a ) => {
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return ( await fetch( '/wp-json/leadloop/v1/submit/' + a.formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: { text_1: 'Hook "Person" & Co', email_1: a.mail, number_1: '750' } } ) } ) ).status;
	}, { formId, mail } );
	check( 'submission accepted', status === 200, status );

	const ok = received.find( ( item ) => item.url === '/ok?source=qa' );
	let payload = {};
	try {
		payload = JSON.parse( ok.body );
	} catch ( error ) {}
	check( 'webhook received as a JSON POST', !! ok && ok.method === 'POST' && /application\/json/.test( ok.type || '' ), JSON.stringify( received.map( ( item ) => item.method + ' ' + item.url ) ) );
	check( 'payload has the contact with its tags', payload.contact && payload.contact.email === mail && payload.contact.name === 'Hook "Person" & Co' && payload.contact.id > 0 && payload.contact.tags.join() === tagHook, JSON.stringify( payload.contact ) );
	check( 'payload has the submission answers and form title', payload.submission && payload.submission.form_id === formId && payload.submission.form_title === 'QA throwaway hook ' + stamp && payload.submission.fields.some( ( field ) => field.id === 'number_1' && String( field.value ) === '750' ), JSON.stringify( payload.submission ) );
	check( 'payload names the workflow and the site', payload.workflow && payload.workflow.id === workflowId && payload.workflow.name === 'QA wf hook ' + stamp && payload.site_url === SITE + '/', JSON.stringify( payload.workflow ) + payload.site_url );
	check( 'each webhook is sent exactly once; the private address never receives one', received.length === 2 && received.filter( ( item ) => item.url === '/fail' ).length === 1, JSON.stringify( received.map( ( item ) => item.url ) ) );

	// History of the run.
	await page.goto( admin( 'leadloop-workflows&activity=' + workflowId ), { waitUntil: 'load' } );
	const log = ( await page.locator( 'tr.leadloop-run-row .leadloop-log' ).textContent() ).replace( /\s+/g, ' ' );
	check( 'history: success with answer 200', /Webhook sent \(answer 200\)/.test( log ), log );
	check( 'history: error answer 500 is reported', /answered with error 500/.test( log ), log );
	check( 'history: private address is refused', /Webhook could not be sent/.test( log ), log );
	check( 'history: empty address is skipped', /Webhook skipped/.test( log ), log );
	check( 'a failed webhook does not stop the next steps (run finished, tag added)', /Added tags: QA After/.test( log ) && ( await page.locator( '.leadloop-stat--done .leadloop-stat__value' ).innerText() ).trim() === '1' && ! ( await phpNoise( page ) ), log );
	await page.locator( 'details.leadloop-history summary' ).click();
	await page.screenshot( { path: path.join( __dirname, 'p4-webhook-activity.png' ), fullPage: true } );

	// Clean up.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const wfRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf hook' } );
	while ( ( await wfRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), wfRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop-contacts&s=' + short ), { waitUntil: 'load' } );
	const contactRows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
	const contactCount = await contactRows.count();
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const tagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: stamp } );
	const tagCount = await tagRows.count();
	while ( ( await tagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), tagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const formRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway hook' } );
	while ( ( await formRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), formRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	check( 'cleanup: workflow, 1 contact, 2 tags and the form removed', ( await wfRows.count() ) === 0 && contactCount === 1 && tagCount === 2 && ( await formRows.count() ) === 0, contactCount + ',' + tagCount );
	check( 'no console or page errors', problems.length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	server.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 14 ).join( '\n' ) );
	process.exit( 2 );
} );
