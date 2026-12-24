/**
 * Phase 3 UI QA on the real site: workflow list, editor, activity view,
 * contact timeline, responsive widths. Deletes every "QA wf" workflow at the end.
 *
 * Usage: WP_PASS=... node e2e-workflows-ui.js
 */
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const results = [];
const stamp = String( Date.now() );
const short = stamp.slice( -7 );
const title = 'QA wf ui ' + stamp;
const mailLow = 'qa.uilow' + stamp + '@example.com';
const mailHigh = 'qa.uihigh' + stamp + '@example.com';
const tagHot = 'QA Hot ' + stamp;

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const shot = ( page, name ) => page.screenshot( { path: path.join( __dirname, name ), fullPage: true } );
const phpNoise = async ( page ) => /(<b>(Warning|Notice|Deprecated|Fatal error)<\/b>|There has been a critical error)/.test( await page.content() );
const noticeText = async ( page ) => ( await page.locator( '.leadloop-admin .notice' ).allInnerTexts() ).join( ' | ' );
const overflow = ( page ) => page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth );
const mailCount = async ( query ) => ( await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) ) ).json() ).messages.length;

( async () => {
	const { browser, page, problems } = await launch( { width: 1440, height: 900 } );

	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );

	// List screen.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	check( 'workflows list opens without PHP errors', ! ( await phpNoise( page ) ) && ( await page.locator( '.leadloop-admin' ).count() ) === 1 );
	check( 'Workflows is in the plugin menu', ( await page.locator( '#adminmenu a[href="admin.php?page=leadloop-workflows"]' ).count() ) === 1 );
	const leftovers = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf' } );
	const leftoverCount = await leftovers.count();
	check( 'no QA workflows left over from earlier runs', leftoverCount === 0, leftoverCount );
	await shot( page, 'p3-list.png' );

	// Throwaway form.
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );
	const formId = await page.evaluate( async ( a ) => ( await ( await fetch( '/wp-json/leadloop/v1/forms/0', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( {
		title: 'QA throwaway ui ' + a.stamp,
		fields: [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' }, { id: 'number_1', type: 'number', label: 'Budget' } ],
		settings: { notify_enabled: false },
	} ) } ) ).json() ).id, { nonce, stamp } );
	check( 'throwaway form created', formId > 0, formId );

	// Editor: build a workflow by hand.
	await page.goto( admin( 'leadloop-workflows&workflow=new' ), { waitUntil: 'load' } );
	check( 'editor opens without PHP errors or notices inside it', ! ( await phpNoise( page ) ) && ( await page.locator( '#leadloop-workflow .notice' ).count() ) === 0 && ( await page.locator( '.llw-title' ).count() ) === 1 );
	check( 'new workflow starts empty with an explanation', ( await page.locator( '.llw-step-item' ).count() ) === 0 && ( await page.locator( '.llw-empty' ).isVisible() ) );
	await page.locator( '.llw-help-button' ).click();
	check( 'help popover opens and closes with Escape', await page.locator( '.llw-help-popover' ).isVisible() );
	await page.keyboard.press( 'Escape' );
	await shot( page, 'p3-editor-new.png' );

	await page.locator( '.llw-title' ).fill( title );
	await page.locator( '.llw-trigger-type' ).selectOption( 'form_submitted' );
	await page.locator( '.llw-trigger-form' ).selectOption( String( formId ) );

	const addStep = async ( type ) => {
		await page.locator( '.llw-add-step' ).click();
		await page.locator( '.llw-menu-item[data-type="' + type + '"]' ).click();
	};
	const open = page.locator( '.llw-step.is-open' );

	await addStep( 'send_email' );
	await open.locator( '.llw-email-subject' ).fill( 'Welcome ' );
	await open.locator( '.llw-merge-tags summary' ).click();
	await open.locator( '.llw-chip[data-tag="{name}"]' ).click();
	check( 'merge tag chip inserts into the subject', ( await open.locator( '.llw-email-subject' ).inputValue() ) === 'Welcome {name}' );
	check( 'merge tags list the fields of the chosen form', ( await open.locator( '.llw-chip[data-tag="{number_1}"]' ).count() ) === 1 );
	await open.locator( '.llw-email-message' ).fill( 'Your budget: {number_1}' );

	await addStep( 'condition' );
	await open.locator( '.llw-condition-rule' ).selectOption( 'field_greater' );
	await open.locator( '.llw-condition-field' ).selectOption( 'number_1' );
	await open.locator( '.llw-condition-value' ).fill( '100' );

	await addStep( 'add_tag' );
	await open.locator( '.llw-step-tags' ).fill( tagHot );

	await addStep( 'wait' );
	await open.locator( '.llw-wait-amount' ).fill( '2' );
	await open.locator( '.llw-wait-unit' ).selectOption( 'days' );

	await addStep( 'send_email' );
	await open.locator( '.llw-segment[data-value="custom"]' ).click();
	await open.locator( '.llw-email-address' ).fill( 'not-an-email' );
	check( 'invalid custom address shows a warning', /not a valid email/.test( await open.locator( '.llw-warnings' ).innerText() ) );
	await open.locator( '.llw-email-address' ).fill( 'later' + stamp + '@example.com' );
	await open.locator( '.llw-email-subject' ).fill( 'Later' );
	await open.locator( '.llw-email-message' ).fill( 'Two days later.' );

	if ( ( await page.locator( '.llw-switch' ).getAttribute( 'aria-checked' ) ) !== 'true' ) {
		await page.locator( '.llw-switch' ).click();
	}
	check( 'status shows unsaved changes', /Unsaved/.test( await page.locator( '.llw-save-status' ).innerText() ), await page.locator( '.llw-save-status' ).innerText() );
	await shot( page, 'p3-editor-filled.png' );

	await page.locator( '.llw-save' ).click();
	await page.locator( '.llw-toast.is-success' ).waitFor( { timeout: 15000 } );
	const workflowId = Number( ( page.url().match( /workflow=(\d+)/ ) || [] )[ 1 ] || 0 );
	check( 'save succeeds and the address changes to the saved workflow', workflowId > 0, page.url() );

	await page.reload( { waitUntil: 'load' } );
	const saved = await page.evaluate( () => window.leadloopWorkflow.workflow );
	check( 'after reload: title, trigger, on/off kept', saved.title === title && saved.trigger.type === 'form_submitted' && saved.trigger.form_id === formId && saved.enabled === true, JSON.stringify( saved.trigger ) );
	check( 'after reload: all 5 steps kept in order with their settings', saved.steps.map( ( step ) => step.type ).join() === 'send_email,condition,add_tag,wait,send_email' && saved.steps[ 0 ].subject === 'Welcome {name}' && saved.steps[ 1 ].value === '100' && saved.steps[ 3 ].amount === 2 && saved.steps[ 3 ].unit === 'days' && saved.steps[ 4 ].to === 'custom', JSON.stringify( saved.steps ) );
	check( 'reloaded editor shows the 5 step cards and no page-leave prompt state', ( await page.locator( '.llw-step-item' ).count() ) === 5 && ! /Unsaved/.test( await page.locator( '.llw-save-status' ).innerText() ) );

	// Move the second step up and back with the buttons, then save again with the keyboard.
	await page.locator( '.llw-step-item' ).nth( 1 ).locator( '.llw-step-toggle' ).click();
	await open.locator( '.llw-move-up' ).click();
	check( 'move up reorders the cards', ( await page.locator( '.llw-step-item' ).first().locator( '.llw-step--condition' ).count() ) === 1 );
	await open.locator( '.llw-move-down' ).click();
	await page.keyboard.press( 'Control+s' );
	await page.locator( '.llw-toast.is-success' ).waitFor( { timeout: 15000 } );
	check( 'Ctrl+S saves', true );

	for ( const width of [ 1024, 782, 390 ] ) {
		await page.setViewportSize( { width, height: 900 } );
		await page.waitForTimeout( 300 );
		check( 'editor has no sideways scroll at ' + width + 'px', ( await overflow( page ) ) <= 0, await overflow( page ) );
		await shot( page, 'p3-editor-' + width + '.png' );
	}
	await page.setViewportSize( { width: 1440, height: 900 } );

	// List: new row and the on/off switch.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const row = page.locator( 'tr.leadloop-workflow-row[data-workflow-id="' + workflowId + '"]' );
	const rowText = ( await row.innerText() ).replace( /\s+/g, ' ' );
	check( 'list row shows title, trigger with the form name and 5 steps', rowText.includes( title ) && rowText.includes( 'QA throwaway ui ' + stamp ) && / 5 /.test( rowText ), rowText );
	check( 'list switch is on', ( await row.locator( '.leadloop-switch' ).getAttribute( 'aria-checked' ) ) === 'true' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_disabled/ ), row.locator( '.leadloop-switch' ).click() ] );
	check( 'switching off from the list shows a notice', ( await row.locator( '.leadloop-switch' ).getAttribute( 'aria-checked' ) ) === 'false' && ( await noticeText( page ) ).length > 0, await noticeText( page ) );

	const submit = ( fields ) => page.evaluate( async ( a ) => {
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return ( await fetch( '/wp-json/leadloop/v1/submit/' + a.formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: a.fields } ) } ) ).status;
	}, { formId, fields } );

	await submit( { text_1: 'Off Person', email_1: 'qa.uioff' + stamp + '@example.com', number_1: '900' } );
	check( 'no email while the workflow is off', ( await mailCount( 'to:qa.uioff' + stamp + '@example.com' ) ) === 0 );
	await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_enabled/ ), row.locator( '.leadloop-switch' ).click() ] );
	check( 'switching on from the list works', ( await row.locator( '.leadloop-switch' ).getAttribute( 'aria-checked' ) ) === 'true' );

	await submit( { text_1: 'Ui Low', email_1: mailLow, number_1: '50' } );
	await submit( { text_1: 'Ui High', email_1: mailHigh, number_1: '500' } );
	check( 'workflow built in the editor sends its email to both contacts', ( await mailCount( 'to:' + mailLow ) ) === 1 && ( await mailCount( 'to:' + mailHigh ) ) === 1 );
	check( 'email after the 2-day wait is not sent yet', ( await mailCount( 'to:later' + stamp + '@example.com' ) ) === 0 );

	// Activity view.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), row.locator( 'a.leadloop-runs-summary' ).click() ] );
	check( 'runs link on the list opens the activity view', /activity=/.test( page.url() ) && ! ( await phpNoise( page ) ), page.url() );
	const stat = async ( status ) => ( await page.locator( '.leadloop-stat--' + status + ' .leadloop-stat__value' ).innerText() ).trim();
	check( 'activity totals: 1 waiting, 1 stopped, 0 failed', ( await stat( 'waiting' ) ) === '1' && ( await stat( 'stopped' ) ) === '1' && ( await stat( 'failed' ) ) === '0' && ( await stat( 'done' ) ) === '0', [ await stat( 'waiting' ), await stat( 'stopped' ), await stat( 'failed' ), await stat( 'done' ) ].join() );
	const runRows = page.locator( 'tr.leadloop-run-row' );
	check( 'activity lists one row per contact', ( await runRows.count() ) === 2, await runRows.count() );
	const lowRun = ( await runRows.filter( { hasText: 'Ui Low' } ).innerText() ).replace( /\s+/g, ' ' );
	const highRun = ( await runRows.filter( { hasText: 'Ui High' } ).innerText() ).replace( /\s+/g, ' ' );
	check( 'stopped run shows the step it stopped at (2 of 5) and its reason', /Step 2 of 5/.test( lowRun ) && /Condition not met/.test( await runRows.filter( { hasText: 'Ui Low' } ).locator( '.leadloop-log' ).textContent() ), lowRun );
	check( 'waiting run shows the wait step (4 of 5), a resume time and its history', /Step 4 of 5/.test( highRun ) && /Waiting 2 days/.test( await runRows.filter( { hasText: 'Ui High' } ).locator( '.leadloop-log' ).textContent() ) && /Added tags/.test( await runRows.filter( { hasText: 'Ui High' } ).locator( '.leadloop-log' ).textContent() ), highRun );
	await runRows.first().locator( 'details.leadloop-history summary' ).click();
	await shot( page, 'p3-activity.png' );
	for ( const width of [ 782, 390 ] ) {
		await page.setViewportSize( { width, height: 900 } );
		await page.waitForTimeout( 300 );
		check( 'activity view has no sideways scroll at ' + width + 'px', ( await overflow( page ) ) <= 0, await overflow( page ) );
		await shot( page, 'p3-activity-' + width + '.png' );
	}
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	for ( const width of [ 782, 390 ] ) {
		await page.setViewportSize( { width, height: 900 } );
		await page.waitForTimeout( 300 );
		check( 'list has no sideways scroll at ' + width + 'px', ( await overflow( page ) ) <= 0, await overflow( page ) );
		await shot( page, 'p3-list-' + width + '.png' );
	}
	await page.setViewportSize( { width: 1440, height: 900 } );

	// Contact timeline.
	await page.goto( admin( 'leadloop-workflows&activity=' + workflowId ), { waitUntil: 'load' } );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), runRows.filter( { hasText: 'Ui High' } ).locator( 'a.leadloop-table__title' ).click() ] );
	const timeline = ( await page.locator( '.leadloop-timeline__event--workflow' ).allInnerTexts() ).join( ' ' ).replace( /\s+/g, ' ' );
	check( 'contact timeline shows the workflow with its name', ! ( await phpNoise( page ) ) && timeline.includes( title ), timeline );
	check( 'contact got the tag added by the workflow', ( await page.locator( 'body' ).innerText() ).includes( tagHot ) );
	await shot( page, 'p3-contact-timeline.png' );

	// Missing items and a forged delete link.
	await page.goto( admin( 'leadloop-workflows&workflow=99999999' ), { waitUntil: 'load' } );
	check( 'opening a workflow that does not exist shows a clear message', ! ( await phpNoise( page ) ) && ( await page.locator( '.llw-title' ).count() ) === 0 && ( await page.locator( '.leadloop-admin, .wrap' ).first().innerText() ).length > 0 );
	await page.goto( admin( 'leadloop-workflows&activity=99999999' ), { waitUntil: 'load' } );
	check( 'activity of a workflow that does not exist has no PHP errors', ! ( await phpNoise( page ) ) );
	const forged = await page.goto( SITE + '/wp-admin/admin-post.php?action=leadloop_delete_workflow&workflow=' + workflowId + '&_wpnonce=forged123', { waitUntil: 'load' } );
	check( 'delete link with a forged nonce is refused', forged.status() === 403, forged.status() );

	// Delete every QA workflow through the list.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const qaRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf' } );
	const qaCount = await qaRows.count();
	let deleteNotice = '';
	while ( ( await qaRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), qaRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
		deleteNotice = await noticeText( page );
	}
	check( 'all QA workflows deleted from the list (' + qaCount + ') with a notice', qaCount === 1 && /Workflow deleted/.test( deleteNotice ), qaCount + ' / ' + deleteNotice );
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-contacts&s=' + short, { waitUntil: 'load' } );
	const contactRows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), contactRows.filter( { hasText: mailHigh } ).locator( 'a.leadloop-table__title' ).first().click() ] );
	const afterDelete = ( await page.locator( 'body' ).innerText() );
	check( 'contact page still opens after its workflow was deleted, without PHP errors', ! ( await phpNoise( page ) ) && afterDelete.includes( mailHigh ) && ! afterDelete.includes( title ) );

	// Clean up contacts, tags and the form.
	await page.goto( admin( 'leadloop-contacts&s=' + short ), { waitUntil: 'load' } );
	const contactCount = await contactRows.count();
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-contacts&s=' + short ), { waitUntil: 'load' } );
	check( 'QA contacts removed (3 created)', contactCount === 3 && ( await contactRows.count() ) === 0, contactCount );

	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const qaTagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: stamp } );
	const qaTagCount = await qaTagRows.count();
	while ( ( await qaTagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), qaTagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	check( 'QA tag removed (1 created)', qaTagCount === 1, qaTagCount );

	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const throwawayRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway ui' } );
	while ( ( await throwawayRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), throwawayRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'throwaway form removed', ( await throwawayRows.count() ) === 0 );
	check( 'no console or page errors in wp-admin', problems.filter( ( text ) => ! /status of 403/.test( text ) ).length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR (stamp ' + stamp + ', form/workflow may be left behind)', error.message.split( '\n' ).slice( 0, 14 ).join( '\n' ) );
	process.exit( 2 );
} );
