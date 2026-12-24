/**
 * Phase 3 engine QA on the real site: triggers, steps, conditions, waits, loop guard.
 * Workflows are created through the REST endpoint; results are read from Mailpit
 * and the contacts screens. Throwaway data carries a unique stamp.
 *
 * Usage: WP_PASS=... node e2e-engine.js
 */
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const results = [];
const stamp = String( Date.now() );
const short = stamp.slice( -7 );
const mailLow = 'qa.low' + stamp + '@example.com';
const mailHigh = 'qa.high' + stamp + '@example.com';
const mailLoop = 'qa.loop' + stamp + '@example.com';
const tagLead = 'QA Lead ' + stamp;
const tagVip = 'QA VIP ' + stamp;
const tagNew = 'QA New ' + stamp;
const tagLoop = 'QA Loop ' + stamp;

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const sleep = ( ms ) => new Promise( ( resolve ) => setTimeout( resolve, ms ) );

async function mails( query ) {
	const list = await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) ) ).json();
	return Promise.all( list.messages.map( async ( message ) => ( await fetch( MAILPIT + '/message/' + message.ID ) ).json() ) );
}

( async () => {
	const { browser, page, problems } = await launch( { width: 1440, height: 900 } );

	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const setup = await page.evaluate( async ( a ) => {
		const post = async ( path, body ) => {
			const response = await fetch( '/wp-json/leadloop/v1/' + path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( body ) } );
			return { status: response.status, body: await response.json() };
		};
		const fields = [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' }, { id: 'number_1', type: 'number', label: 'Budget' } ];
		const form = ( await post( 'forms/0', { title: 'QA throwaway engine ' + a.stamp, fields, settings: { notify_enabled: false, contact_tags: a.tagLead } } ) ).body;
		const loopForm = ( await post( 'forms/0', { title: 'QA throwaway engine loop ' + a.stamp, fields: fields.slice( 0, 2 ), settings: { notify_enabled: false, contact_tags: a.tagLoop } } ) ).body;
		const wf = ( title, trigger, steps, enabled ) => post( 'workflows/0', { title: 'QA wf ' + title + ' ' + a.stamp, trigger, steps, enabled: enabled !== false } );

		const main = await wf( 'main', { type: 'form_submitted', form_id: form.id }, [
			{ id: 'a', type: 'send_email', to: 'contact', subject: 'Hi {name} from {form_title} <b>', message: 'Budget {number_1}\nWorkflow {workflow_name}\n<script>x</script>\n{all_fields}' },
			{ id: 'b', type: 'condition', rule: 'field_greater', field_id: 'number_1', value: '100' },
			{ id: 'c', type: 'add_tag', tags: a.tagVip },
			{ id: 'd', type: 'wait', amount: 1, unit: 'minutes' },
			{ id: 'e', type: 'condition', rule: 'not_has_tag', tag: a.tagLead },
			{ id: 'f', type: 'send_email', to: 'custom', to_address: 'ops' + a.stamp + '@example.com', subject: 'Followup {email}', message: 'After the wait.' },
		] );
		const vip = await wf( 'vip', { type: 'tag_added', tag: a.tagVip.toLowerCase() }, [
			{ type: 'send_email', to: 'custom', to_address: 'vip' + a.stamp + '@example.com', subject: 'VIP {email} {phone}|', message: 'Hello {name}' },
			{ type: 'remove_tag', tags: a.tagLead },
		] );
		const removed = await wf( 'removed', { type: 'tag_removed', tag: a.tagLead }, [
			{ type: 'send_email', to: 'custom', to_address: 'removed' + a.stamp + '@example.com', subject: 'Removed {name}', message: 'x' },
		] );
		const created = await wf( 'created', { type: 'contact_created' }, [ { type: 'add_tag', tags: a.tagNew } ] );
		const off = await wf( 'off', { type: 'form_submitted', form_id: 0 }, [
			{ type: 'send_email', to: 'custom', to_address: 'off' + a.stamp + '@example.com', subject: 'Off', message: 'x' },
		], false );
		const otherForm = await wf( 'otherform', { type: 'form_submitted', form_id: loopForm.id }, [
			{ type: 'send_email', to: 'custom', to_address: 'other' + a.stamp + '@example.com', subject: 'Other form {name}', message: 'x' },
		] );
		// Two workflows that trigger each other forever unless the engine stops them.
		const loopA = await wf( 'loopA', { type: 'tag_added', tag: a.tagLoop }, [ { type: 'remove_tag', tags: a.tagLoop } ] );
		const loopB = await wf( 'loopB', { type: 'tag_removed', tag: a.tagLoop }, [ { type: 'add_tag', tags: a.tagLoop } ] );
		const bad = await wf( 'bad', { type: 'nonsense', form_id: 'x' }, [ { type: 'nope' }, { type: 'wait', amount: 99999, unit: 'years' }, 'junk' ], true );

		const anonymous = await fetch( '/wp-json/leadloop/v1/workflows/0', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { title: 'x' } ) } );
		const missing = await post( 'workflows/99999999', { title: 'x' } );

		return { formId: form.id, loopFormId: loopForm.id, main, vip, removed, created, off, otherForm, loopA, loopB, bad, anonymousStatus: anonymous.status, missingStatus: missing.status };
	}, { nonce, stamp, tagLead, tagVip, tagNew, tagLoop } );

	const created = [ 'main', 'vip', 'removed', 'created', 'off', 'otherForm', 'loopA', 'loopB', 'bad' ];
	check( 'all workflows saved through REST', created.every( ( key ) => setup[ key ].status === 200 && setup[ key ].body.id > 0 ), JSON.stringify( created.map( ( key ) => setup[ key ].status ) ) );
	check( 'saved steps keep type, order and settings', setup.main.body.workflow.steps.map( ( step ) => step.type ).join() === 'send_email,condition,add_tag,wait,condition,send_email' && setup.main.body.workflow.steps[ 3 ].amount === 1, JSON.stringify( setup.main.body.workflow.steps ) );
	const bad = setup.bad.body.workflow;
	check( 'invalid trigger and steps are cleaned on save', bad && bad.trigger.type === 'form_submitted' && bad.trigger.form_id === 0 && bad.steps.length === 1 && bad.steps[ 0 ].amount === 1000 && bad.steps[ 0 ].unit === 'minutes', JSON.stringify( bad ) );
	check( 'saving without login is refused', [ 401, 403 ].includes( setup.anonymousStatus ), setup.anonymousStatus );
	check( 'saving a workflow that does not exist returns 404', setup.missingStatus === 404, setup.missingStatus );

	const submit = ( formId, fields ) => page.evaluate( async ( args ) => {
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return ( await fetch( '/wp-json/leadloop/v1/submit/' + args.formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: args.fields } ) } ) ).status;
	}, { formId, fields } );

	const lowStatus = await submit( setup.formId, { text_1: 'Low <i>Person</i>', email_1: mailLow, number_1: '50' } );
	const highStatus = await submit( setup.formId, { text_1: 'High Person', email_1: mailHigh, number_1: '500' } );
	const submittedAt = Date.now();
	check( 'both submissions accepted', lowStatus === 200 && highStatus === 200, lowStatus + ',' + highStatus );

	const lowMails = await mails( 'to:' + mailLow );
	const highMails = await mails( 'to:' + mailHigh );
	check( 'form trigger: email step sent to each contact once', lowMails.length === 1 && highMails.length === 1, lowMails.length + ',' + highMails.length );
	const lowMail = lowMails[ 0 ] || { Subject: '', HTML: '' };
	check( 'email subject fills {name} and {form_title}', lowMail.Subject === 'Hi Low Person from QA throwaway engine ' + stamp, lowMail.Subject );
	check( 'email body fills {field}, {workflow_name} and {all_fields}', /Budget 50/.test( lowMail.HTML ) && lowMail.HTML.includes( 'QA wf main ' + stamp ) && /<table/.test( lowMail.HTML ) && lowMail.HTML.includes( mailLow ), lowMail.HTML );
	check( 'HTML typed into a subject or message is removed on save', ! /<script>/.test( lowMail.HTML ) && ! /<b>/.test( setup.main.body.workflow.steps[ 0 ].subject ), setup.main.body.workflow.steps[ 0 ].subject );

	const vipMails = await mails( 'to:vip' + stamp + '@example.com' );
	check( 'condition false stops the run (no VIP email for budget 50)', vipMails.length === 1 && vipMails[ 0 ].Subject === 'VIP ' + mailHigh + ' |', JSON.stringify( vipMails.map( ( mail ) => mail.Subject ) ) );
	const removedMails = await mails( 'to:removed' + stamp + '@example.com' );
	check( 'tag-removed trigger fires after a remove-tag step', removedMails.length === 1 && removedMails[ 0 ].Subject === 'Removed High Person', JSON.stringify( removedMails.map( ( mail ) => mail.Subject ) ) );
	check( 'switched-off workflow does not run', ( await mails( 'to:off' + stamp + '@example.com' ) ).length === 0 );
	check( 'workflow for another form does not run', ( await mails( 'to:other' + stamp + '@example.com' ) ).length === 0 );
	check( 'no follow-up email before the wait is over', ( await mails( 'to:ops' + stamp + '@example.com' ) ).length === 0 );

	// Tags as shown on the contacts list.
	await page.goto( admin( 'leadloop-contacts&s=' + short ), { waitUntil: 'load' } );
	const rows = page.locator( '.wp-list-table tbody tr' );
	const rowText = async ( text ) => ( await rows.filter( { hasText: text } ).innerText() ).replace( /\s+/g, ' ' );
	const lowRow = await rowText( mailLow );
	const highRow = await rowText( mailHigh );
	check( 'low contact: form tag + contact-created tag, no VIP tag', lowRow.includes( tagLead ) && lowRow.includes( tagNew ) && ! lowRow.includes( tagVip ), lowRow );
	check( 'high contact: VIP + new tags added, lead tag removed', highRow.includes( tagVip ) && highRow.includes( tagNew ) && ! highRow.includes( tagLead ), highRow );

	// Loop guard: must answer normally instead of running forever.
	const loopStarted = Date.now();
	const loopStatus = await submit( setup.loopFormId, { text_1: 'Loop Person', email_1: mailLoop } );
	check( 'workflows that trigger each other do not hang the submission', loopStatus === 200 && Date.now() - loopStarted < 15000, loopStatus + ' in ' + ( Date.now() - loopStarted ) + 'ms' );
	const otherMails = await mails( 'to:other' + stamp + '@example.com' );
	check( 'form-specific workflow runs for its own form', otherMails.length === 1 && otherMails[ 0 ].Subject === 'Other form Loop Person', JSON.stringify( otherMails.map( ( mail ) => mail.Subject ) ) );

	// Wait step: resumed by the scheduled task after one minute.
	let followUps = [];
	while ( Date.now() - submittedAt < 200000 ) {
		await sleep( 10000 );
		await fetch( SITE + '/wp-cron.php?doing_wp_cron=' + ( Date.now() / 1000 ).toFixed( 6 ) ).catch( () => {} );
		await sleep( 2000 );
		followUps = await mails( 'to:ops' + stamp + '@example.com' );
		if ( followUps.length ) {
			break;
		}
	}
	const waited = Math.round( ( Date.now() - submittedAt ) / 1000 );
	check( 'wait step: follow-up email arrives after the wait, only for the contact that passed the conditions', followUps.length === 1 && followUps[ 0 ].Subject === 'Followup ' + mailHigh && waited >= 60, followUps.length + ' mails after ' + waited + 's ' + JSON.stringify( followUps.map( ( mail ) => mail.Subject ) ) );
	await fetch( SITE + '/wp-cron.php?doing_wp_cron=' + ( Date.now() / 1000 ).toFixed( 6 ) ).catch( () => {} );
	await sleep( 3000 );
	check( 'follow-up email is not sent twice', ( await mails( 'to:ops' + stamp + '@example.com' ) ).length === 1 );

	// Switch every QA workflow off so nothing keeps running; the UI test deletes them.
	const switchedOff = await page.evaluate( async ( a ) => {
		const statuses = [];
		for ( const item of a.items ) {
			const response = await fetch( '/wp-json/leadloop/v1/workflows/' + item.id, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( Object.assign( {}, item.workflow, { enabled: false } ) ) } );
			statuses.push( response.status + ':' + ( await response.json() ).workflow.enabled );
		}
		return statuses;
	}, { nonce, items: created.map( ( key ) => setup[ key ].body ) } );
	check( 'workflows can be updated and switched off through REST', switchedOff.every( ( value ) => value === '200:false' ), switchedOff.join() );

	// Delete the QA workflows through the list screen.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const wfRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf' } );
	const wfCount = await wfRows.count();
	while ( ( await wfRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), wfRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	check( 'QA workflows deleted (9 created)', wfCount === 9, wfCount );

	// Clean up contacts, tags and forms.
	await page.goto( admin( 'leadloop-contacts&s=' + short ), { waitUntil: 'load' } );
	const contactCount = await rows.count();
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-contacts&s=' + short ), { waitUntil: 'load' } );
	check( 'QA contacts removed (3 created)', contactCount === 3 && ( await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count() ) === 0, contactCount );

	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const qaTagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: stamp } );
	const qaTagCount = await qaTagRows.count();
	while ( ( await qaTagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), qaTagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	check( 'QA tags removed (4 created)', qaTagCount === 4, qaTagCount );

	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const throwawayRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway engine' } );
	while ( ( await throwawayRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), throwawayRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'throwaway forms removed', ( await throwawayRows.count() ) === 0 );
	check( 'no console or page errors', problems.filter( ( text ) => ! /status of (401|403|404)/.test( text ) ).length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 14 ).join( '\n' ) );
	process.exit( 2 );
} );
