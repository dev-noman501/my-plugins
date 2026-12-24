<?php
/**
 * Admin screens for contacts and tags.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Contacts list, contact detail, tags screen and their actions.
 */
class LeadLoop_Contacts_Admin {

	const PAGE_CONTACTS    = 'leadloop-contacts';
	const PAGE_TAGS        = 'leadloop-tags';
	const TIMELINE_ANSWERS = 3;
	const ANSWER_LENGTH    = 80;

	/**
	 * Display order of timeline events that happened in the same second.
	 */
	const TIMELINE_ORDER = array(
		'submission' => 0,
		'tag'        => 1,
		'workflow'   => 2,
		'created'    => 3,
	);

	/**
	 * Notice code for each error LeadLoop_Contacts::update() can return.
	 */
	const UPDATE_ERROR_NOTICES = array(
		'leadloop_contact_not_found' => 'contact_missing',
		'leadloop_contact_empty'     => 'contact_empty',
		'leadloop_contact_duplicate' => 'contact_duplicate',
	);

	/**
	 * Hooks the actions of the contacts and tags screens.
	 */
	public static function register() {
		$actions = array(
			'leadloop_delete_contact'     => 'handle_delete_contact',
			'leadloop_save_contact'       => 'handle_save_contact',
			'leadloop_add_contact_tags'   => 'handle_add_contact_tags',
			'leadloop_remove_contact_tag' => 'handle_remove_contact_tag',
			'leadloop_add_tag'            => 'handle_add_tag',
			'leadloop_delete_tag'         => 'handle_delete_tag',
			'leadloop_export_contacts'    => 'handle_export_contacts',
		);

		foreach ( $actions as $action => $method ) {
			add_action( 'admin_post_' . $action, array( __CLASS__, $method ) );
		}
	}

	/**
	 * Adds the Contacts and Tags pages to the plugin menu.
	 *
	 * @param string $parent_slug Slug of the plugin's top-level menu.
	 * @param string $capability  Capability required to open the pages.
	 * @return array Hook suffix of each page, keyed by page slug.
	 */
	public static function register_menu( $parent_slug, $capability ) {
		$page_hooks = array(
			self::PAGE_CONTACTS => add_submenu_page(
				$parent_slug,
				__( 'Contacts', 'leadloop' ),
				__( 'Contacts', 'leadloop' ),
				$capability,
				self::PAGE_CONTACTS,
				array( __CLASS__, 'render_contacts_page' )
			),
			self::PAGE_TAGS     => add_submenu_page(
				$parent_slug,
				__( 'Tags', 'leadloop' ),
				__( 'Tags', 'leadloop' ),
				$capability,
				self::PAGE_TAGS,
				array( __CLASS__, 'render_tags_page' )
			),
		);

		add_action( 'load-' . $page_hooks[ self::PAGE_CONTACTS ], array( __CLASS__, 'handle_bulk_delete_contacts' ) );

		return $page_hooks;
	}

	/**
	 * URL of the contacts list.
	 *
	 * @param array $filters Optional "s" (search text) and "tag_id".
	 * @return string
	 */
	public static function contacts_url( array $filters = array() ) {
		return add_query_arg( urlencode_deep( array_filter( $filters ) ), admin_url( 'admin.php?page=' . self::PAGE_CONTACTS ) );
	}

	/**
	 * URL of the detail view of a contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @return string
	 */
	public static function contact_url( $contact_id ) {
		return add_query_arg( 'contact', (int) $contact_id, self::contacts_url() );
	}

	/**
	 * URL of the tags screen.
	 *
	 * @return string
	 */
	public static function tags_url() {
		return admin_url( 'admin.php?page=' . self::PAGE_TAGS );
	}

	/**
	 * Returns the best short label for a contact: name, then email, then phone.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	public static function contact_label( array $contact ) {
		foreach ( array( 'name', 'email', 'phone' ) as $detail ) {
			if ( '' !== $contact[ $detail ] ) {
				return $contact[ $detail ];
			}
		}

		return __( '(no name)', 'leadloop' );
	}

	/**
	 * Reads the list filters from the query string.
	 *
	 * @return array "s" (search text) and "tag_id".
	 */
	private static function requested_filters() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only view parameter.
		$search = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';

		return array(
			's'      => $search,
			'tag_id' => LeadLoop_Admin::query_id( 'tag_id' ),
		);
	}

	/**
	 * Converts the URL filters into the arguments LeadLoop_Contacts expects.
	 *
	 * @param array $filters "s" (search text) and "tag_id".
	 * @return array
	 */
	private static function repository_filters( array $filters ) {
		return array(
			'search' => $filters['s'],
			'tag_id' => $filters['tag_id'],
		);
	}

	/**
	 * Reads a numeric ID from a submitted form.
	 *
	 * @param string $key Field name.
	 * @return int
	 */
	private static function posted_id( $key ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Callers verify the nonce, which includes this ID.
		return isset( $_POST[ $key ] ) ? absint( wp_unslash( $_POST[ $key ] ) ) : 0;
	}

	/**
	 * Reads a text value from a submitted form.
	 *
	 * @param string $key Field name.
	 * @return string
	 */
	private static function posted_text( $key ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Callers verify the nonce first.
		return isset( $_POST[ $key ] ) && is_string( $_POST[ $key ] ) ? sanitize_text_field( wp_unslash( $_POST[ $key ] ) ) : '';
	}

	/**
	 * Deletes one contact.
	 */
	public static function handle_delete_contact() {
		LeadLoop_Admin::require_capability();

		$contact_id = LeadLoop_Admin::query_id( 'contact' );

		check_admin_referer( 'leadloop_delete_contact_' . $contact_id );

		LeadLoop_Admin::redirect_with_notice( self::contacts_url(), 'contacts_deleted', LeadLoop_Contacts::delete( array( $contact_id ) ) );
	}

	/**
	 * Deletes the contacts selected in the list table.
	 */
	public static function handle_bulk_delete_contacts() {
		if ( ! isset( $_POST['contact'] ) || ! is_array( $_POST['contact'] ) ) {
			return;
		}

		LeadLoop_Admin::require_capability();
		check_admin_referer( 'bulk-' . LeadLoop_Contacts_Table::PLURAL );

		$action = isset( $_POST['action'] ) ? sanitize_key( wp_unslash( $_POST['action'] ) ) : '';

		if ( 'delete' !== $action && isset( $_POST['action2'] ) ) {
			$action = sanitize_key( wp_unslash( $_POST['action2'] ) );
		}

		if ( 'delete' !== $action ) {
			return;
		}

		$deleted = LeadLoop_Contacts::delete( array_map( 'absint', wp_unslash( $_POST['contact'] ) ) );

		LeadLoop_Admin::redirect_with_notice( self::contacts_url( self::requested_filters() ), 'contacts_deleted', $deleted );
	}

	/**
	 * Saves the name, email and phone of a contact.
	 */
	public static function handle_save_contact() {
		LeadLoop_Admin::require_capability();

		$contact_id = self::posted_id( 'contact' );

		check_admin_referer( 'leadloop_save_contact_' . $contact_id );

		$email = self::posted_text( 'contact_email' );

		// Reject a mistyped address here; the repository would otherwise store it as empty.
		if ( '' !== $email && ! is_email( $email ) ) {
			LeadLoop_Admin::redirect_with_notice( self::contact_url( $contact_id ), 'contact_email_invalid' );
		}

		$result = LeadLoop_Contacts::update(
			$contact_id,
			array(
				'name'  => self::posted_text( 'contact_name' ),
				'email' => $email,
				'phone' => self::posted_text( 'contact_phone' ),
			)
		);

		$notice = is_wp_error( $result ) ? ( self::UPDATE_ERROR_NOTICES[ $result->get_error_code() ] ?? 'contact_missing' ) : 'contact_saved';

		LeadLoop_Admin::redirect_with_notice( 'contact_missing' === $notice ? self::contacts_url() : self::contact_url( $contact_id ), $notice );
	}

	/**
	 * Adds one or more tags to a contact.
	 */
	public static function handle_add_contact_tags() {
		LeadLoop_Admin::require_capability();

		$contact_id = self::posted_id( 'contact' );

		check_admin_referer( 'leadloop_add_contact_tags_' . $contact_id );

		if ( ! LeadLoop_Contacts::get( $contact_id ) ) {
			LeadLoop_Admin::redirect_with_notice( self::contacts_url(), 'contact_missing' );
		}

		$names = LeadLoop_Tags::parse_names( self::posted_text( 'tag_names' ) );

		LeadLoop_Tags::add_names_to_contact( $contact_id, $names );
		LeadLoop_Admin::redirect_with_notice( self::contact_url( $contact_id ), $names ? 'contact_tags_added' : 'tag_invalid' );
	}

	/**
	 * Removes one tag from a contact.
	 */
	public static function handle_remove_contact_tag() {
		LeadLoop_Admin::require_capability();

		$contact_id = LeadLoop_Admin::query_id( 'contact' );
		$tag_id     = LeadLoop_Admin::query_id( 'tag_id' );

		check_admin_referer( 'leadloop_remove_contact_tag_' . $contact_id . '_' . $tag_id );

		$removed = LeadLoop_Tags::remove_from_contact( $contact_id, $tag_id );

		LeadLoop_Admin::redirect_with_notice( self::contact_url( $contact_id ), $removed ? 'contact_tag_removed' : 'tag_missing' );
	}

	/**
	 * Creates tags from the tags screen.
	 */
	public static function handle_add_tag() {
		LeadLoop_Admin::require_capability();
		check_admin_referer( 'leadloop_add_tag' );

		$names = LeadLoop_Tags::parse_names( self::posted_text( 'tag_names' ) );

		array_map( array( 'LeadLoop_Tags', 'get_or_create' ), $names );
		LeadLoop_Admin::redirect_with_notice( self::tags_url(), $names ? 'tag_saved' : 'tag_invalid' );
	}

	/**
	 * Deletes a tag and removes it from every contact.
	 */
	public static function handle_delete_tag() {
		LeadLoop_Admin::require_capability();

		$tag_id = LeadLoop_Admin::query_id( 'tag_id' );

		check_admin_referer( 'leadloop_delete_tag_' . $tag_id );

		LeadLoop_Admin::redirect_with_notice( self::tags_url(), LeadLoop_Tags::delete( $tag_id ) ? 'tag_deleted' : 'tag_missing' );
	}

	/**
	 * Downloads the contacts that match the current filters as a CSV file.
	 */
	public static function handle_export_contacts() {
		LeadLoop_Admin::require_capability();
		check_admin_referer( 'leadloop_export_contacts' );

		$contacts        = LeadLoop_Contacts::query( self::repository_filters( self::requested_filters() ), 0 );
		$tags_by_contact = LeadLoop_Tags::for_contacts( wp_list_pluck( $contacts, 'id' ) );
		$rows            = array();

		foreach ( $contacts as $contact ) {
			$rows[] = array(
				$contact['name'],
				$contact['email'],
				$contact['phone'],
				implode( ', ', wp_list_pluck( $tags_by_contact[ $contact['id'] ], 'name' ) ),
				get_date_from_gmt( $contact['created_at'] ),
			);
		}

		LeadLoop_CSV::download(
			'contacts',
			array( __( 'Name', 'leadloop' ), __( 'Email', 'leadloop' ), __( 'Phone', 'leadloop' ), __( 'Tags', 'leadloop' ), __( 'Added', 'leadloop' ) ),
			$rows
		);
	}

	/**
	 * Renders the contacts list or the detail view of one contact.
	 */
	public static function render_contacts_page() {
		$contact_id = LeadLoop_Admin::query_id( 'contact' );

		echo '<div class="wrap leadloop-admin">';

		LeadLoop_Admin::render_header(
			__( 'Contacts', 'leadloop' ),
			__( 'Everyone who filled in one of your forms, in one place.', 'leadloop' ),
			__( 'Everyone who filled in one of your forms. LeadLoop recognises returning people by their email address, or by phone number when there is no email.', 'leadloop' )
		);

		if ( $contact_id ) {
			self::render_contact_detail( $contact_id );
		} else {
			self::render_contacts_list();
		}

		echo '</div>';
	}

	/**
	 * Prints the contacts list with its search box, tag filter and export button.
	 */
	private static function render_contacts_list() {
		if ( ! LeadLoop_Contacts::count() ) {
			LeadLoop_Admin::render_empty_state(
				__( 'No contacts yet', 'leadloop' ),
				__( 'Contacts appear here automatically when someone submits a form that asks for an email address or phone number.', 'leadloop' )
			);
			return;
		}

		$filters = self::requested_filters();
		$table   = new LeadLoop_Contacts_Table( self::repository_filters( $filters ) );

		$table->prepare_items();
		?>
		<form method="get" class="leadloop-filter">
			<input type="hidden" name="page" value="<?php echo esc_attr( self::PAGE_CONTACTS ); ?>">
			<label class="screen-reader-text" for="leadloop-contact-search"><?php esc_html_e( 'Search contacts', 'leadloop' ); ?></label>
			<input type="search" name="s" id="leadloop-contact-search" class="leadloop-filter__search" value="<?php echo esc_attr( $filters['s'] ); ?>" placeholder="<?php esc_attr_e( 'Search name, email or phone', 'leadloop' ); ?>">
			<label class="screen-reader-text" for="leadloop-contact-tag"><?php esc_html_e( 'Filter by tag', 'leadloop' ); ?></label>
			<select name="tag_id" id="leadloop-contact-tag">
				<option value="0"><?php esc_html_e( 'All tags', 'leadloop' ); ?></option>
				<?php foreach ( LeadLoop_Tags::all() as $tag ) : ?>
					<option value="<?php echo esc_attr( $tag['id'] ); ?>" <?php selected( $filters['tag_id'], $tag['id'] ); ?>><?php echo esc_html( $tag['name'] ); ?></option>
				<?php endforeach; ?>
			</select>
			<button type="submit" class="button"><?php esc_html_e( 'Filter', 'leadloop' ); ?></button>
			<?php if ( $filters['s'] || $filters['tag_id'] ) : ?>
				<a class="leadloop-filter__clear" href="<?php echo esc_url( self::contacts_url() ); ?>"><?php esc_html_e( 'Clear', 'leadloop' ); ?></a>
			<?php endif; ?>
			<a class="button leadloop-filter__export" href="<?php echo esc_url( LeadLoop_Admin::export_url( 'leadloop_export_contacts', array_filter( $filters ) ) ); ?>"><?php esc_html_e( 'Export CSV', 'leadloop' ); ?></a>
		</form>

		<form method="post" class="leadloop-card leadloop-card--flush leadloop-list" data-leadloop-bulk-confirm="<?php esc_attr_e( 'Delete the selected contacts? Their submissions are kept. This cannot be undone.', 'leadloop' ); ?>">
			<?php $table->display(); ?>
		</form>
		<?php
	}

	/**
	 * Prints the detail view of one contact: details, tags and timeline.
	 *
	 * @param int $contact_id Contact ID.
	 */
	private static function render_contact_detail( $contact_id ) {
		$contact = LeadLoop_Contacts::get( $contact_id );

		if ( ! $contact ) {
			LeadLoop_Admin::render_empty_state(
				__( 'Contact not found', 'leadloop' ),
				__( 'It may have been deleted.', 'leadloop' ),
				self::contacts_url(),
				__( 'Back to contacts', 'leadloop' )
			);
			return;
		}

		$tags = LeadLoop_Tags::for_contact( $contact_id );
		?>
		<p class="leadloop-back">
			<a class="button" href="<?php echo esc_url( self::contacts_url() ); ?>">&larr; <?php esc_html_e( 'Back to contacts', 'leadloop' ); ?></a>
		</p>

		<div class="leadloop-contact">
			<div class="leadloop-contact__side">
				<?php
				self::render_details_card( $contact );
				self::render_tags_card( $contact, $tags );
				?>
			</div>
			<div class="leadloop-contact__main">
				<?php self::render_timeline_card( $contact, $tags ); ?>
			</div>
		</div>
		<?php
	}

	/**
	 * Prints the card that edits a contact's name, email and phone.
	 *
	 * @param array $contact Contact row.
	 */
	private static function render_details_card( array $contact ) {
		$fields = array(
			'name'  => array( __( 'Name', 'leadloop' ), 'text' ),
			'email' => array( __( 'Email', 'leadloop' ), 'email' ),
			'phone' => array( __( 'Phone', 'leadloop' ), 'tel' ),
		);
		?>
		<div class="leadloop-card">
			<h2 class="leadloop-card__title"><?php esc_html_e( 'Details', 'leadloop' ); ?></h2>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="leadloop-fields">
				<input type="hidden" name="action" value="leadloop_save_contact">
				<input type="hidden" name="contact" value="<?php echo esc_attr( $contact['id'] ); ?>">
				<?php wp_nonce_field( 'leadloop_save_contact_' . $contact['id'] ); ?>

				<?php foreach ( $fields as $detail => $field ) : ?>
					<p class="leadloop-field">
						<label for="<?php echo esc_attr( 'leadloop-contact-' . $detail ); ?>"><?php echo esc_html( $field[0] ); ?></label>
						<input type="<?php echo esc_attr( $field[1] ); ?>" id="<?php echo esc_attr( 'leadloop-contact-' . $detail ); ?>" name="<?php echo esc_attr( 'contact_' . $detail ); ?>" value="<?php echo esc_attr( $contact[ $detail ] ); ?>">
					</p>
				<?php endforeach; ?>

				<p class="leadloop-field__hint"><?php esc_html_e( 'A contact needs an email address or a phone number.', 'leadloop' ); ?></p>

				<div class="leadloop-fields__actions">
					<button type="submit" class="button button-primary leadloop-button"><?php esc_html_e( 'Save contact', 'leadloop' ); ?></button>
					<a class="button leadloop-danger" href="<?php echo esc_url( LeadLoop_Admin::delete_url( 'leadloop_delete_contact', 'contact', $contact['id'] ) ); ?>" data-leadloop-confirm="<?php esc_attr_e( 'Delete this contact? Their submissions are kept. This cannot be undone.', 'leadloop' ); ?>"><?php esc_html_e( 'Delete', 'leadloop' ); ?></a>
				</div>
			</form>
		</div>
		<?php
	}

	/**
	 * Prints the card that shows, adds and removes a contact's tags.
	 *
	 * @param array $contact Contact row.
	 * @param array $tags    Tags of the contact.
	 */
	private static function render_tags_card( array $contact, array $tags ) {
		?>
		<div class="leadloop-card">
			<h2 class="leadloop-card__title"><?php esc_html_e( 'Tags', 'leadloop' ); ?></h2>

			<?php if ( $tags ) : ?>
				<p class="leadloop-chips">
					<?php foreach ( $tags as $tag ) : ?>
						<span class="leadloop-chip leadloop-chip--removable">
							<?php echo esc_html( $tag['name'] ); ?>
							<a class="leadloop-chip__remove" href="<?php echo esc_url( self::remove_tag_url( $contact['id'], $tag['id'] ) ); ?>" aria-label="<?php /* translators: %s: tag name. */ echo esc_attr( sprintf( __( 'Remove tag %s', 'leadloop' ), $tag['name'] ) ); ?>">&times;</a>
						</span>
					<?php endforeach; ?>
				</p>
			<?php else : ?>
				<p class="leadloop-muted"><?php esc_html_e( 'This contact has no tags yet.', 'leadloop' ); ?></p>
			<?php endif; ?>

			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="leadloop-inline-form">
				<input type="hidden" name="action" value="leadloop_add_contact_tags">
				<input type="hidden" name="contact" value="<?php echo esc_attr( $contact['id'] ); ?>">
				<?php wp_nonce_field( 'leadloop_add_contact_tags_' . $contact['id'] ); ?>
				<label class="screen-reader-text" for="leadloop-contact-add-tags"><?php esc_html_e( 'Add tags', 'leadloop' ); ?></label>
				<input type="text" id="leadloop-contact-add-tags" name="tag_names" list="leadloop-tag-names" placeholder="<?php esc_attr_e( 'Add tags, separated by commas', 'leadloop' ); ?>" required>
				<?php self::render_tag_datalist(); ?>
				<button type="submit" class="button"><?php esc_html_e( 'Add', 'leadloop' ); ?></button>
			</form>
		</div>
		<?php
	}

	/**
	 * Prints the datalist that suggests existing tag names.
	 */
	private static function render_tag_datalist() {
		echo '<datalist id="leadloop-tag-names">';

		foreach ( LeadLoop_Tags::all() as $tag ) {
			printf( '<option value="%s"></option>', esc_attr( $tag['name'] ) );
		}

		echo '</datalist>';
	}

	/**
	 * Nonce-protected URL that removes one tag from a contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @param int $tag_id     Tag ID.
	 * @return string
	 */
	private static function remove_tag_url( $contact_id, $tag_id ) {
		$url = add_query_arg(
			array(
				'action'  => 'leadloop_remove_contact_tag',
				'contact' => (int) $contact_id,
				'tag_id'  => (int) $tag_id,
			),
			admin_url( 'admin-post.php' )
		);

		return wp_nonce_url( $url, 'leadloop_remove_contact_tag_' . (int) $contact_id . '_' . (int) $tag_id );
	}

	/**
	 * Prints the timeline card: submissions, tags added, workflows entered and the creation of the contact, newest first.
	 *
	 * @param array $contact Contact row.
	 * @param array $tags    Tags of the contact.
	 */
	private static function render_timeline_card( array $contact, array $tags ) {
		$events = self::timeline_events( $contact, $tags );
		?>
		<div class="leadloop-card">
			<h2 class="leadloop-card__title"><?php esc_html_e( 'Timeline', 'leadloop' ); ?></h2>
			<ol class="leadloop-timeline">
				<?php foreach ( $events as $event ) : ?>
					<li class="leadloop-timeline__event leadloop-timeline__event--<?php echo esc_attr( $event['type'] ); ?>">
						<p class="leadloop-timeline__title">
							<?php echo esc_html( $event['title'] ); ?>
							<?php if ( '' !== $event['status'] ) : ?>
								<?php LeadLoop_Workflows_Admin::render_status_pill( $event['status'], LeadLoop_Workflow_Runs::statuses() ); ?>
							<?php endif; ?>
						</p>
						<p class="leadloop-timeline__date"><?php echo esc_html( LeadLoop_Admin::format_date( $event['time'] ) ); ?></p>
						<?php if ( $event['answers'] ) : ?>
							<ul class="leadloop-timeline__answers">
								<?php foreach ( $event['answers'] as $label => $value ) : ?>
									<li><strong><?php echo esc_html( $label ); ?>:</strong> <?php echo esc_html( $value ); ?></li>
								<?php endforeach; ?>
							</ul>
						<?php endif; ?>
						<?php
						if ( $event['log'] ) {
							LeadLoop_Workflows_Admin::render_log_lines( $event['log'] );
						}
						?>
						<?php if ( $event['url'] ) : ?>
							<a class="leadloop-timeline__link" href="<?php echo esc_url( $event['url'] ); ?>"><?php echo esc_html( $event['link_label'] ); ?></a>
						<?php endif; ?>
					</li>
				<?php endforeach; ?>
			</ol>
		</div>
		<?php
	}

	/**
	 * Collects the timeline events of a contact, newest first.
	 *
	 * @param array $contact Contact row.
	 * @param array $tags    Tags of the contact.
	 * @return array Events: type, title, time (GMT), answers, url, link_label, status and log.
	 */
	private static function timeline_events( array $contact, array $tags ) {
		$form_titles = LeadLoop_Admin::form_titles();
		$events      = array(
			self::timeline_event( 'created', __( 'Contact created', 'leadloop' ), $contact['created_at'] ),
		);

		foreach ( $tags as $tag ) {
			/* translators: %s: tag name. */
			$events[] = self::timeline_event( 'tag', sprintf( __( 'Tag added: %s', 'leadloop' ), $tag['name'] ), $tag['added_at'] );
		}

		foreach ( LeadLoop_Submissions::for_contact( $contact['id'] ) as $submission ) {
			$form_title = $form_titles[ $submission['form_id'] ] ?? __( '(deleted form)', 'leadloop' );

			$events[] = self::timeline_event(
				'submission',
				/* translators: %s: form title. */
				sprintf( __( 'Submitted: %s', 'leadloop' ), $form_title ),
				$submission['created_at'],
				self::first_answers( $submission['entry'] ),
				LeadLoop_Admin::submission_view_url( $submission['id'] ),
				__( 'View submission', 'leadloop' )
			);
		}

		foreach ( LeadLoop_Workflow_Runs::for_contact( $contact['id'] ) as $run ) {
			$workflow = LeadLoop_Workflows::get( $run['workflow_id'] );

			$event = self::timeline_event(
				'workflow',
				/* translators: %s: workflow name. */
				sprintf( __( 'Entered workflow: %s', 'leadloop' ), $workflow ? $workflow['title'] : __( '(deleted workflow)', 'leadloop' ) ),
				$run['created_at'],
				array(),
				$workflow ? LeadLoop_Workflows_Admin::activity_url( $workflow['id'] ) : '',
				__( 'View workflow activity', 'leadloop' )
			);

			$event['status'] = $run['status'];
			$event['log']    = $run['log'];
			$events[]        = $event;
		}

		// Newest first; events in the same second follow TIMELINE_ORDER so "created" stays last.
		usort(
			$events,
			static function ( $first, $second ) {
				$by_time = strcmp( $second['time'], $first['time'] );

				return 0 !== $by_time ? $by_time : self::TIMELINE_ORDER[ $first['type'] ] - self::TIMELINE_ORDER[ $second['type'] ];
			}
		);

		return $events;
	}

	/**
	 * Builds one timeline event.
	 *
	 * @param string $type       Event type: created, tag, submission or workflow.
	 * @param string $title      Event title.
	 * @param string $time       MySQL datetime in GMT.
	 * @param array  $answers    Answers to show, keyed by label.
	 * @param string $url        Link to more detail, if any.
	 * @param string $link_label Text of that link.
	 * @return array The event; "status" and "log" are filled for workflow events only.
	 */
	private static function timeline_event( $type, $title, $time, array $answers = array(), $url = '', $link_label = '' ) {
		$status = '';
		$log    = array();

		return compact( 'type', 'title', 'time', 'answers', 'url', 'link_label', 'status', 'log' );
	}

	/**
	 * Returns the first non-empty answers of a submission, shortened for display.
	 *
	 * @param array $entry Submission answers.
	 * @return array Values keyed by field label.
	 */
	private static function first_answers( array $entry ) {
		$answers = array();

		foreach ( $entry as $answer ) {
			$value = trim( (string) ( $answer['value'] ?? '' ) );

			if ( '' === $value ) {
				continue;
			}

			$answers[ (string) ( $answer['label'] ?? '' ) ] = wp_html_excerpt( $value, self::ANSWER_LENGTH, '…' );

			if ( count( $answers ) >= self::TIMELINE_ANSWERS ) {
				break;
			}
		}

		return $answers;
	}

	/**
	 * Renders the tags screen.
	 */
	public static function render_tags_page() {
		$tags = LeadLoop_Tags::all();

		echo '<div class="wrap leadloop-admin">';

		LeadLoop_Admin::render_header(
			__( 'Tags', 'leadloop' ),
			__( 'Labels that group your contacts.', 'leadloop' ),
			__( "Tags are labels you put on contacts, for example 'new lead' or 'customer'. A form can add tags automatically — set that in the form's Settings tab.", 'leadloop' )
		);
		?>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="leadloop-card leadloop-inline-form leadloop-tag-form">
			<input type="hidden" name="action" value="leadloop_add_tag">
			<?php wp_nonce_field( 'leadloop_add_tag' ); ?>
			<label for="leadloop-new-tag"><?php esc_html_e( 'Add a tag', 'leadloop' ); ?></label>
			<input type="text" id="leadloop-new-tag" name="tag_names" maxlength="<?php echo esc_attr( LeadLoop_Tags::MAX_NAME_LENGTH ); ?>" placeholder="<?php esc_attr_e( 'For example: new lead', 'leadloop' ); ?>" required>
			<button type="submit" class="button button-primary leadloop-button"><?php esc_html_e( 'Add tag', 'leadloop' ); ?></button>
		</form>
		<?php
		if ( ! $tags ) {
			LeadLoop_Admin::render_empty_state(
				__( 'No tags yet', 'leadloop' ),
				__( 'Add your first tag above, or let a form add tags automatically from its Settings tab.', 'leadloop' )
			);
			echo '</div>';
			return;
		}
		?>
		<div class="leadloop-card leadloop-card--flush">
			<table class="leadloop-table">
				<thead>
					<tr>
						<th scope="col"><?php esc_html_e( 'Tag', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Contacts', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Actions', 'leadloop' ); ?></th>
					</tr>
				</thead>
				<tbody>
					<?php
					foreach ( $tags as $tag ) {
						self::render_tag_row( $tag );
					}
					?>
				</tbody>
			</table>
		</div>
		<?php
		echo '</div>';
	}

	/**
	 * Prints one row of the tags table.
	 *
	 * @param array $tag Tag row with its contact count.
	 */
	private static function render_tag_row( array $tag ) {
		$contacts_url = self::contacts_url( array( 'tag_id' => $tag['id'] ) );
		$confirm      = sprintf(
			/* translators: %s: number of contacts. */
			_n(
				'Delete this tag? It is removed from %s contact. The contact stays.',
				'Delete this tag? It is removed from %s contacts. The contacts stay.',
				$tag['contacts'],
				'leadloop'
			),
			number_format_i18n( $tag['contacts'] )
		);
		?>
		<tr>
			<td data-label="<?php esc_attr_e( 'Tag', 'leadloop' ); ?>">
				<a class="leadloop-chip" href="<?php echo esc_url( $contacts_url ); ?>"><?php echo esc_html( $tag['name'] ); ?></a>
			</td>
			<td data-label="<?php esc_attr_e( 'Contacts', 'leadloop' ); ?>">
				<a class="leadloop-count" href="<?php echo esc_url( $contacts_url ); ?>"><?php echo esc_html( number_format_i18n( $tag['contacts'] ) ); ?></a>
			</td>
			<td data-label="<?php esc_attr_e( 'Actions', 'leadloop' ); ?>">
				<div class="leadloop-actions">
					<a href="<?php echo esc_url( $contacts_url ); ?>"><?php esc_html_e( 'View contacts', 'leadloop' ); ?></a>
					<a class="leadloop-danger" href="<?php echo esc_url( LeadLoop_Admin::delete_url( 'leadloop_delete_tag', 'tag_id', $tag['id'] ) ); ?>" data-leadloop-confirm="<?php echo esc_attr( $confirm ); ?>"><?php esc_html_e( 'Delete', 'leadloop' ); ?></a>
				</div>
			</td>
		</tr>
		<?php
	}
}
