/**
 * Regression check for form emails after the mailer change: admin
 * notification and auto-reply. Creates one throwaway form and removes it.
 *
 * Usage: WP_PASS=... node e2e-form-emails.js
 */
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const stamp = String( Date.now() );
const visitor = 'qa.mail' + stamp + '@example.com';
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const mails = async ( query ) => {
	const list = await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) ) ).json();
	return Promise.all( list.messages.map( async ( m ) => ( await fetch( MAILPIT + '/message/' + m.ID ) ).json() ) );
};

( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-builder', { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const status = await page.evaluate( async ( a ) => {
		const form = await ( await fetch( '/wp-json/leadloop/v1/forms/0', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( {
			title: 'QA throwaway mail ' + a.stamp,
			fields: [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' }, { id: 'textarea_1', type: 'textarea', label: 'Message' } ],
			settings: { notify_enabled: true, notify_to: 'owner' + a.stamp + '@example.com', notify_subject: 'New: {form_title} from {text_1}', reply_enabled: true, reply_field: 'email_1', reply_subject: 'Thanks {text_1}', reply_message: 'Hi {text_1},\nYou wrote: {textarea_1}\n{all_fields}', contact_enabled: false },
		} ) } ) ).json();
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return ( await fetch( '/wp-json/leadloop/v1/submit/' + form.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: { text_1: 'Mail Person', email_1: a.visitor, textarea_1: 'Line one & <b>two</b> {all_fields}' } } ) } ) ).status;
	}, { nonce, stamp, visitor } );
	check( 'submission accepted', status === 200, status );

	const notify = ( await mails( 'to:owner' + stamp + '@example.com' ) )[ 0 ];
	const reply = ( await mails( 'to:' + visitor ) )[ 0 ];
	check( 'admin notification sent with filled subject', !! notify && notify.Subject === 'New: QA throwaway mail ' + stamp + ' from Mail Person', notify && notify.Subject );
	check( 'admin notification has the answers table and Reply-To', !! notify && /<table/.test( notify.HTML ) && notify.HTML.includes( visitor ) && ( notify.ReplyTo || [] ).some( ( r ) => r.Address === visitor ), notify && JSON.stringify( notify.ReplyTo ) );
	check( 'auto-reply sent with filled subject', !! reply && reply.Subject === 'Thanks Mail Person', reply && reply.Subject );
	check( 'auto-reply fills field tags, keeps line breaks, shows the table once', !! reply && /Hi Mail Person,<br/.test( reply.HTML ) && ( reply.HTML.match( /<table/g ) || [] ).length === 1, reply && reply.HTML );
	check( 'submitted HTML is escaped and a typed {all_fields} is not expanded', !! reply && ! /<b>two/.test( reply.HTML ) && reply.HTML.includes( '{all_fields}' ), reply && reply.HTML );

	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	const rows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway mail' } );
	while ( ( await rows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), rows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'throwaway form removed', ( await rows.count() ) === 0 );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => { console.log( results.join( '\n' ) ); console.error( 'SCRIPT ERROR', error.message ); process.exit( 2 ); } );
