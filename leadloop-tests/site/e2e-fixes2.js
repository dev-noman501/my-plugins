/**
 * Checks for the fixes made after the second code review: the loop guard
 * across scheduled runs, searches with "&" and "#", style limits, nested
 * values and numbers that are not finite. Throwaway data is removed.
 *
 * Takes about six minutes, because the loop guard needs three one-minute waits.
 *
 * Usage: WP_PASS=... node e2e-fixes2.js
 */
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const stamp = String( Date.now() );
const short = stamp.slice( -7 );
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const sleep = ( ms ) => new Promise( ( resolve ) => setTimeout( resolve, ms ) );
const mailCount = async ( query ) => ( await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) ) ).json() ).messages.length;
const runCron = () => fetch( SITE + '/wp-cron.php?doing_wp_cron=' + ( Date.now() / 1000 ).toFixed( 6 ) ).catch( () => {} );

const tagLoop = 'QA Loop2 ' + stamp;
const loopInbox = 'loop2' + stamp + '@example.com';
const search = 'A&B #' + short;
const mailOne = 'qa.one' + stamp + '@example.com';
const mailTwo = 'qa.two' + stamp + '@example.com';
const mailPlain = 'qa.plain' + stamp + '@example.com';
const mailLoop = 'qa.loop2' + stamp + '@example.com';

// The guard allows five generations. One round is: A waits, removes the tag, B adds it back, A starts again.
// A starts as generation 0, 2 and 4; the next B would be generation 5 and is refused.
const LOOP_EMAILS = 3;

( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const setup = await page.evaluate( async ( a ) => {
		const post = async ( route, body ) => ( await ( await fetch( '/wp-json/leadloop/v1/' + route, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( body ) } ) ).json() );
		const fields = [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' }, { id: 'number_1', type: 'number', label: 'Budget' } ];
		const form = await post( 'forms/0', {
			title: 'QA throwaway fixes2 ' + a.stamp,
			fields,
			settings: { notify_enabled: false, style: { radius: 999, font_size: 2, gap: 500, max_width: 99999 } },
		} );
		const nested = await post( 'forms/0', {
			title: 'QA throwaway fixes2 nested ' + a.stamp,
			fields: [ { id: 'text_1', type: 'text', label: [ 'Nested' ], placeholder: { deep: [ 'x' ] } }, { id: 'email_1', type: 'email', label: 'Email' } ],
			settings: { notify_enabled: false, submit_label: [ 'Send' ], style: { accent: [ '#000000' ], radius: [ 9 ] } },
		} );
		const loopForm = await post( 'forms/0', { title: 'QA throwaway fixes2 loop ' + a.stamp, fields: fields.slice( 0, 2 ), settings: { notify_enabled: false, contact_tags: a.tagLoop } } );
		// Two workflows that restart each other. The wait moves every round into a new scheduled run.
		const loopA = await post( 'workflows/0', { title: 'QA wf fixes2 loopA ' + a.stamp, enabled: true, trigger: { type: 'tag_added', tag: a.tagLoop }, steps: [
			{ type: 'send_email', to: 'custom', to_address: a.loopInbox, subject: 'Loop round', message: 'x' },
			{ type: 'wait', amount: 1, unit: 'minutes' },
			{ type: 'remove_tag', tags: a.tagLoop },
		] } );
		const loopB = await post( 'workflows/0', { title: 'QA wf fixes2 loopB ' + a.stamp, enabled: true, trigger: { type: 'tag_removed', tag: a.tagLoop }, steps: [ { type: 'add_tag', tags: a.tagLoop } ] } );
		const noValue = await post( 'workflows/0', { title: 'QA wf fixes2 novalue ' + a.stamp, enabled: false, trigger: { type: 'form_submitted', form_id: form.id }, steps: [ { type: 'condition', rule: 'field_empty', field_id: 'text_1' } ] } );

		return { form, nested, loopForm, loopA, loopB, noValue };
	}, { nonce, stamp, tagLoop, loopInbox } );

	const style = setup.form.form.settings.style;
	check( 'style numbers outside the limits are brought back inside on save', style.radius === 50 && style.font_size === 10 && style.gap === 80 && style.max_width === 2000, JSON.stringify( style ) );
	const nested = JSON.stringify( setup.nested.form || null );
	check( 'form with nested values saves without the word "Array"', setup.nested.id > 0 && setup.nested.form.fields.length === 2 && ! /Array/.test( nested ), JSON.stringify( setup.nested ).slice( 0, 400 ) );
	check( 'condition step without a value saves an empty value', setup.noValue.id > 0 && setup.noValue.workflow.steps[ 0 ].value === '', JSON.stringify( setup.noValue ) );

	const submit = ( formId, fields ) => page.evaluate( async ( args ) => {
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		const response = await fetch( '/wp-json/leadloop/v1/submit/' + args.formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: args.fields } ) } );
		return { status: response.status, body: await response.json() };
	}, { formId, fields } );

	// Start the loop first; it is checked at the end.
	const loopStarted = Date.now();
	const loopSubmit = await submit( setup.loopForm.id, { text_1: 'Loop Person', email_1: mailLoop } );
	check( 'loop form submission accepted', loopSubmit.status === 200, loopSubmit.status );

	// A number that PHP reads as infinite.
	const huge = await submit( setup.form.id, { text_1: 'Huge Person', email_1: 'qa.huge' + stamp + '@example.com', number_1: '1e999' } );
	check( 'number that is not finite is refused with a field error', huge.status === 422 && huge.body.errors && huge.body.errors.number_1 === 'Please enter a number.', huge.status + ' ' + JSON.stringify( huge.body ) );

	// Search text with "&" and "#".
	const sent = [
		await submit( setup.form.id, { text_1: 'One ' + search, email_1: mailOne, number_1: '1' } ),
		await submit( setup.form.id, { text_1: 'Two ' + search, email_1: mailTwo, number_1: '2' } ),
		await submit( setup.form.id, { text_1: 'Plain ' + short, email_1: mailPlain, number_1: '3' } ),
	];
	check( 'three contacts created for the search checks', sent.every( ( reply ) => reply.status === 200 ), sent.map( ( reply ) => reply.status ).join() );

	const rows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
	await page.goto( admin( 'leadloop-contacts&s=' + encodeURIComponent( search ) ), { waitUntil: 'load' } );
	check( 'search with "&" and "#" finds the two matching contacts', ( await rows.count() ) === 2, await rows.count() );

	const exportHref = await page.locator( 'a.leadloop-filter__export' ).getAttribute( 'href' );
	check( 'export link carries the whole search text', new URL( exportHref ).searchParams.get( 's' ) === search, exportHref );
	const csv = await page.evaluate( async ( href ) => ( await fetch( href, { credentials: 'same-origin' } ) ).text(), exportHref );
	check( 'export of that search has the two matching contacts only', csv.includes( mailOne ) && csv.includes( mailTwo ) && ! csv.includes( mailPlain ), csv.slice( 0, 400 ) );

	await rows.filter( { hasText: mailOne } ).locator( 'input[name="contact[]"]' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.waitForLoadState( 'load' );
	const keptSearch = await page.locator( '#leadloop-contact-search' ).inputValue();
	const afterDelete = ( await page.locator( '.wp-list-table tbody' ).innerText() );
	check( 'bulk delete returns to the same search', keptSearch === search && ( await rows.count() ) === 1 && afterDelete.includes( mailTwo ), keptSearch + ' / ' + ( await rows.count() ) + ' rows' );

	// Loop guard: three rounds, then the engine refuses to start another generation.
	let rounds = 0;
	while ( rounds < LOOP_EMAILS && Date.now() - loopStarted < 420000 ) {
		await sleep( 10000 );
		await runCron();
		await sleep( 2000 );
		rounds = await mailCount( 'to:' + loopInbox );
	}
	check( 'loop across scheduled runs keeps going for ' + LOOP_EMAILS + ' rounds', rounds === LOOP_EMAILS, rounds + ' emails after ' + Math.round( ( Date.now() - loopStarted ) / 1000 ) + 's' );

	// The last round is still waiting; give it time to finish and to start a new round if the guard failed.
	const settleUntil = Date.now() + 150000;
	while ( Date.now() < settleUntil ) {
		await sleep( 10000 );
		await runCron();
		await sleep( 2000 );
	}
	rounds = await mailCount( 'to:' + loopInbox );
	check( 'loop stops after the last allowed generation', rounds === LOOP_EMAILS, rounds + ' emails' );
	await page.goto( admin( 'leadloop-contacts&s=' + encodeURIComponent( mailLoop ) ), { waitUntil: 'load' } );
	const loopRow = ( await page.locator( '.wp-list-table tbody' ).innerText() ).replace( /\s+/g, ' ' );
	check( 'loop ends with the tag removed and no restart', loopRow.includes( mailLoop ) && ! loopRow.includes( tagLoop ), loopRow );

	// Clean up: workflows, contacts, tag, forms.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const workflowRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf fixes2' } );
	while ( ( await workflowRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), workflowRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop-contacts&s=' + stamp ), { waitUntil: 'load' } );
	const contactCount = await rows.count();
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	check( 'QA contacts removed (3 left of 4 created)', contactCount === 3, contactCount );
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const tagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: stamp } );
	while ( ( await tagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), tagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const formRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway fixes2' } );
	while ( ( await formRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), formRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'cleanup done', ( await formRows.count() ) === 0 && ( await workflowRows.count() ) === 0 );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => { console.log( results.join( '\n' ) ); console.error( 'SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) ); process.exit( 2 ); } );
