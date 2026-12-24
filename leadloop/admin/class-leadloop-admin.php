<?php
/**
 * Admin screens: forms list, builder shell and submissions.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

require_once LEADLOOP_DIR . 'admin/class-leadloop-csv.php';
require_once LEADLOOP_DIR . 'admin/class-leadloop-submissions-table.php';
require_once LEADLOOP_DIR . 'admin/class-leadloop-contacts-table.php';
require_once LEADLOOP_DIR . 'admin/class-leadloop-contacts-admin.php';
require_once LEADLOOP_DIR . 'admin/class-leadloop-workflows-admin.php';

/**
 * Registers the admin menu, pages and actions.
 */
class LeadLoop_Admin {

	const PAGE_FORMS       = 'leadloop';
	const PAGE_BUILDER     = 'leadloop-builder';
	const PAGE_SUBMISSIONS = 'leadloop-submissions';
	const SORTABLE_VERSION = '1.15.6';

	/**
	 * Notice codes that are always shown as errors.
	 */
	const ERROR_NOTICES = array( 'form_missing', 'export_no_form', 'contact_missing', 'contact_empty', 'contact_duplicate', 'contact_email_invalid', 'tag_invalid', 'tag_missing', 'workflow_missing' );

	/**
	 * Notice codes that report a number of affected items and are errors when that number is zero.
	 */
	const COUNTED_NOTICES = array( 'submissions_deleted', 'contacts_deleted' );

	/**
	 * Hook suffix of each registered page, keyed by page slug.
	 *
	 * @var array
	 */
	private static $page_hooks = array();

	/**
	 * Hooks the admin side of the plugin.
	 */
	public static function register() {
		add_action( 'admin_menu', array( __CLASS__, 'register_menu' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue_assets' ) );
		add_action( 'admin_post_leadloop_delete_form', array( __CLASS__, 'handle_delete_form' ) );
		add_action( 'admin_post_leadloop_delete_submission', array( __CLASS__, 'handle_delete_submission' ) );
		add_action( 'admin_post_leadloop_export_submissions', array( __CLASS__, 'handle_export_submissions' ) );
		add_filter( 'removable_query_args', array( __CLASS__, 'removable_query_args' ) );

		LeadLoop_Contacts_Admin::register();
		LeadLoop_Workflows_Admin::register();
	}

	/**
	 * Lets WordPress drop the one-time notice parameters from the address bar and from pagination links.
	 *
	 * @param string[] $query_args Query parameters WordPress removes after use.
	 * @return string[]
	 */
	public static function removable_query_args( $query_args ) {
		return array_merge( $query_args, array( 'leadloop_notice', 'leadloop_count' ) );
	}

	/**
	 * Adds the menu and its pages.
	 */
	public static function register_menu() {
		$capability = leadloop_capability();

		self::$page_hooks[ self::PAGE_FORMS ] = add_menu_page(
			__( 'LeadLoop Forms', 'leadloop' ),
			__( 'LeadLoop', 'leadloop' ),
			$capability,
			self::PAGE_FORMS,
			array( __CLASS__, 'render_forms_page' ),
			'dashicons-feedback',
			26
		);

		add_submenu_page(
			self::PAGE_FORMS,
			__( 'LeadLoop Forms', 'leadloop' ),
			__( 'All Forms', 'leadloop' ),
			$capability,
			self::PAGE_FORMS,
			array( __CLASS__, 'render_forms_page' )
		);

		self::$page_hooks[ self::PAGE_BUILDER ] = add_submenu_page(
			self::PAGE_FORMS,
			__( 'Form Builder', 'leadloop' ),
			__( 'Add New', 'leadloop' ),
			$capability,
			self::PAGE_BUILDER,
			array( __CLASS__, 'render_builder_page' )
		);

		self::$page_hooks[ self::PAGE_SUBMISSIONS ] = add_submenu_page(
			self::PAGE_FORMS,
			__( 'Submissions', 'leadloop' ),
			__( 'Submissions', 'leadloop' ),
			$capability,
			self::PAGE_SUBMISSIONS,
			array( __CLASS__, 'render_submissions_page' )
		);

		add_action( 'load-' . self::$page_hooks[ self::PAGE_SUBMISSIONS ], array( __CLASS__, 'handle_bulk_delete_submissions' ) );

		self::$page_hooks = array_merge(
			self::$page_hooks,
			LeadLoop_Contacts_Admin::register_menu( self::PAGE_FORMS, $capability ),
			LeadLoop_Workflows_Admin::register_menu( self::PAGE_FORMS, $capability )
		);
	}

	/**
	 * Loads assets on the plugin's own screens only.
	 *
	 * @param string $hook_suffix Current admin page hook.
	 */
	public static function enqueue_assets( $hook_suffix ) {
		$page = array_search( $hook_suffix, self::$page_hooks, true );

		if ( false === $page ) {
			return;
		}

		if ( self::PAGE_BUILDER === $page ) {
			self::enqueue_builder_assets();
			return;
		}

		if ( LeadLoop_Workflows_Admin::PAGE_WORKFLOWS === $page && LeadLoop_Workflows_Admin::is_editor_view() ) {
			LeadLoop_Workflows_Admin::enqueue_editor_assets();
			return;
		}

		wp_enqueue_style( 'leadloop-admin', LEADLOOP_URL . 'assets/css/admin.css', array(), LEADLOOP_VERSION );
		wp_enqueue_script( 'leadloop-admin', LEADLOOP_URL . 'assets/js/admin.js', array(), LEADLOOP_VERSION, true );
	}

	/**
	 * Registers the bundled drag and drop library for the scripts that depend on it.
	 */
	public static function register_sortable() {
		wp_register_script( 'leadloop-sortable', LEADLOOP_URL . 'assets/vendor/sortable.min.js', array(), self::SORTABLE_VERSION, true );
	}

	/**
	 * Loads the builder script, its styles and the data it starts from.
	 */
	private static function enqueue_builder_assets() {
		$form = self::requested_builder_form();

		if ( ! $form ) {
			return;
		}

		self::register_sortable();

		wp_enqueue_style( 'leadloop-builder', LEADLOOP_URL . 'assets/css/builder.css', array(), LEADLOOP_VERSION );
		wp_enqueue_script( 'leadloop-builder', LEADLOOP_URL . 'assets/js/builder.js', array( 'leadloop-sortable', 'wp-i18n' ), LEADLOOP_VERSION, true );
		wp_set_script_translations( 'leadloop-builder', 'leadloop' );

		$defaults = LeadLoop_Forms::default_settings();

		$data = array(
			'form'          => $form,
			'fieldTypes'    => LeadLoop_Field_Types::all(),
			'styleDefaults' => $defaults['style'],
			'restUrl'       => esc_url_raw( rest_url( 'leadloop/v1/' ) ),
			'nonce'         => wp_create_nonce( 'wp_rest' ),
			'formsUrl'      => admin_url( 'admin.php?page=' . self::PAGE_FORMS ),
			'builderUrl'    => admin_url( 'admin.php?page=' . self::PAGE_BUILDER ),
			'shortcodeTag'  => LeadLoop_Renderer::SHORTCODE,
			'adminEmail'    => get_option( 'admin_email' ),
		);

		wp_add_inline_script( 'leadloop-builder', 'window.leadloopBuilder = ' . wp_json_encode( $data ) . ';', 'before' );
	}

	/**
	 * Returns the form the builder should open.
	 *
	 * @return array|null A blank form when no ID is requested, null when the requested form is missing.
	 */
	private static function requested_builder_form() {
		$form_id = self::query_id( 'form_id' );

		if ( ! $form_id ) {
			return array(
				'id'       => 0,
				'title'    => '',
				'fields'   => array(),
				'settings' => LeadLoop_Forms::default_settings(),
			);
		}

		return LeadLoop_Forms::get( $form_id );
	}

	/**
	 * Reads a numeric ID from the query string.
	 *
	 * @param string $key Query parameter name.
	 * @return int
	 */
	public static function query_id( $key ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only view parameter.
		return isset( $_GET[ $key ] ) ? absint( wp_unslash( $_GET[ $key ] ) ) : 0;
	}

	/**
	 * URL of the builder for a form.
	 *
	 * @param int $form_id Form ID, or 0 for a new form.
	 * @return string
	 */
	public static function builder_url( $form_id = 0 ) {
		$url = admin_url( 'admin.php?page=' . self::PAGE_BUILDER );

		return $form_id ? add_query_arg( 'form_id', (int) $form_id, $url ) : $url;
	}

	/**
	 * URL of the submissions list.
	 *
	 * @param int $form_id Form ID to filter by, or 0 for all forms.
	 * @return string
	 */
	public static function submissions_url( $form_id = 0 ) {
		$url = admin_url( 'admin.php?page=' . self::PAGE_SUBMISSIONS );

		return $form_id ? add_query_arg( 'form_id', (int) $form_id, $url ) : $url;
	}

	/**
	 * URL of the detail view of a submission.
	 *
	 * @param int $submission_id Submission ID.
	 * @return string
	 */
	public static function submission_view_url( $submission_id ) {
		return add_query_arg( 'submission', (int) $submission_id, self::submissions_url() );
	}

	/**
	 * Nonce-protected URL that deletes a submission.
	 *
	 * @param int $submission_id Submission ID.
	 * @return string
	 */
	public static function submission_delete_url( $submission_id ) {
		return self::delete_url( 'leadloop_delete_submission', 'submission', $submission_id );
	}

	/**
	 * Builds a nonce-protected admin-post URL that deletes one item.
	 *
	 * @param string $action    Admin-post action name.
	 * @param string $parameter Query parameter that carries the item ID.
	 * @param int    $item_id   Item ID.
	 * @return string
	 */
	public static function delete_url( $action, $parameter, $item_id ) {
		$url = add_query_arg(
			array(
				'action'   => $action,
				$parameter => (int) $item_id,
			),
			admin_url( 'admin-post.php' )
		);

		return wp_nonce_url( $url, $action . '_' . (int) $item_id );
	}

	/**
	 * Builds a nonce-protected admin-post URL that downloads a CSV export.
	 *
	 * @param string $action  Admin-post action name.
	 * @param array  $filters Query parameters that select what is exported.
	 * @return string
	 */
	public static function export_url( $action, array $filters ) {
		$url = add_query_arg( array_merge( array( 'action' => $action ), urlencode_deep( $filters ) ), admin_url( 'admin-post.php' ) );

		return wp_nonce_url( $url, $action );
	}

	/**
	 * Downloads every submission of one form as a CSV file.
	 *
	 * Columns follow the fields found across all rows, so renamed or removed
	 * fields keep their own column.
	 */
	public static function handle_export_submissions() {
		self::require_capability();
		check_admin_referer( 'leadloop_export_submissions' );

		$form_id = self::query_id( 'form_id' );

		if ( ! $form_id ) {
			self::redirect_with_notice( self::submissions_url(), 'export_no_form' );
		}

		$submissions  = LeadLoop_Submissions::all_for_form( $form_id );
		$field_labels = array();

		foreach ( $submissions as $submission ) {
			foreach ( $submission['entry'] as $answer ) {
				if ( isset( $answer['id'] ) ) {
					$field_labels[ $answer['id'] ] = (string) ( $answer['label'] ?? $answer['id'] );
				}
			}
		}

		$rows = array();

		foreach ( $submissions as $submission ) {
			$values = wp_list_pluck( $submission['entry'], 'value', 'id' );
			$row    = array( get_date_from_gmt( $submission['created_at'] ), $submission['page_url'] );

			foreach ( array_keys( $field_labels ) as $field_id ) {
				$row[] = (string) ( $values[ $field_id ] ?? '' );
			}

			$rows[] = $row;
		}

		LeadLoop_CSV::download(
			'submissions-form-' . $form_id,
			array_merge( array( __( 'Submitted', 'leadloop' ), __( 'Page', 'leadloop' ) ), array_values( $field_labels ) ),
			$rows
		);
	}

	/**
	 * Formats a stored GMT date in the site's timezone and date format.
	 *
	 * @param string $gmt_date MySQL datetime in GMT.
	 * @return string
	 */
	public static function format_date( $gmt_date ) {
		$format = get_option( 'date_format' ) . ' ' . get_option( 'time_format' );

		return date_i18n( $format, strtotime( get_date_from_gmt( $gmt_date ) ) );
	}

	/**
	 * Returns the title of every form keyed by form ID.
	 *
	 * @return array
	 */
	public static function form_titles() {
		return wp_list_pluck( LeadLoop_Forms::all(), 'post_title', 'ID' );
	}

	/**
	 * Stops the request unless the current user may manage forms.
	 */
	public static function require_capability() {
		if ( ! current_user_can( leadloop_capability() ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'leadloop' ), 403 );
		}
	}

	/**
	 * Redirects to an admin URL with a notice code and ends the request.
	 *
	 * @param string $url    Destination URL.
	 * @param string $notice Notice code shown on the destination page.
	 * @param int    $count  Number of affected items.
	 */
	public static function redirect_with_notice( $url, $notice, $count = 1 ) {
		wp_safe_redirect(
			add_query_arg(
				array(
					'leadloop_notice' => $notice,
					'leadloop_count'  => (int) $count,
				),
				$url
			)
		);
		exit;
	}

	/**
	 * Deletes a form and its submissions.
	 */
	public static function handle_delete_form() {
		self::require_capability();

		$form_id = self::query_id( 'form_id' );

		check_admin_referer( 'leadloop_delete_form_' . $form_id );

		$deleted = LeadLoop_Forms::delete( $form_id );

		self::redirect_with_notice( admin_url( 'admin.php?page=' . self::PAGE_FORMS ), $deleted ? 'form_deleted' : 'form_missing' );
	}

	/**
	 * Deletes one submission.
	 */
	public static function handle_delete_submission() {
		self::require_capability();

		$submission_id = self::query_id( 'submission' );

		check_admin_referer( 'leadloop_delete_submission_' . $submission_id );

		$deleted = LeadLoop_Submissions::delete( array( $submission_id ) );

		self::redirect_with_notice( self::submissions_url(), 'submissions_deleted', $deleted );
	}

	/**
	 * Deletes the submissions selected in the list table.
	 */
	public static function handle_bulk_delete_submissions() {
		if ( ! isset( $_POST['submission'] ) || ! is_array( $_POST['submission'] ) ) {
			return;
		}

		self::require_capability();
		check_admin_referer( 'bulk-' . LeadLoop_Submissions_Table::PLURAL );

		$action = isset( $_POST['action'] ) ? sanitize_key( wp_unslash( $_POST['action'] ) ) : '';

		if ( 'delete' !== $action && isset( $_POST['action2'] ) ) {
			$action = sanitize_key( wp_unslash( $_POST['action2'] ) );
		}

		if ( 'delete' !== $action ) {
			return;
		}

		$submission_ids = array_map( 'absint', wp_unslash( $_POST['submission'] ) );
		$deleted        = LeadLoop_Submissions::delete( $submission_ids );

		self::redirect_with_notice( self::submissions_url( self::query_id( 'form_id' ) ), 'submissions_deleted', $deleted );
	}

	/**
	 * Prints the notice that matches the code in the query string.
	 */
	private static function render_notice() {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- Read-only display parameters.
		$notice = isset( $_GET['leadloop_notice'] ) ? sanitize_key( wp_unslash( $_GET['leadloop_notice'] ) ) : '';
		$count  = isset( $_GET['leadloop_count'] ) ? absint( wp_unslash( $_GET['leadloop_count'] ) ) : 0;
		// phpcs:enable WordPress.Security.NonceVerification.Recommended

		$message = self::notice_message( $notice, $count );

		if ( '' === $message ) {
			return;
		}

		$type = in_array( $notice, self::ERROR_NOTICES, true ) || ( ! $count && in_array( $notice, self::COUNTED_NOTICES, true ) ) ? 'error' : 'success';

		printf( '<div class="notice notice-%s is-dismissible"><p>%s</p></div>', esc_attr( $type ), esc_html( $message ) );
	}

	/**
	 * Returns the text of a notice code.
	 *
	 * @param string $notice Notice code.
	 * @param int    $count  Number of affected items, for counted notices.
	 * @return string Message, or an empty string for an unknown code.
	 */
	private static function notice_message( $notice, $count ) {
		switch ( $notice ) {
			case 'form_deleted':
				return __( 'Form deleted.', 'leadloop' );

			case 'form_missing':
				return __( 'That form no longer exists.', 'leadloop' );

			case 'submissions_deleted':
				if ( ! $count ) {
					return __( 'No submissions were deleted.', 'leadloop' );
				}
				/* translators: %s: number of submissions. */
				return sprintf( _n( '%s submission deleted.', '%s submissions deleted.', $count, 'leadloop' ), number_format_i18n( $count ) );

			case 'export_no_form':
				return __( 'Choose a form before exporting its submissions.', 'leadloop' );

			case 'contacts_deleted':
				if ( ! $count ) {
					return __( 'No contacts were deleted.', 'leadloop' );
				}
				/* translators: %s: number of contacts. */
				return sprintf( _n( '%s contact deleted.', '%s contacts deleted.', $count, 'leadloop' ), number_format_i18n( $count ) );

			case 'contact_saved':
				return __( 'Contact saved.', 'leadloop' );

			case 'contact_missing':
				return __( 'That contact no longer exists.', 'leadloop' );

			case 'contact_empty':
				return __( 'A contact needs an email address or a phone number.', 'leadloop' );

			case 'contact_duplicate':
				return __( 'Another contact already uses this email address or phone number.', 'leadloop' );

			case 'contact_email_invalid':
				return __( 'Please enter a valid email address. The contact was not changed.', 'leadloop' );

			case 'contact_tags_added':
				return __( 'Tags added to the contact.', 'leadloop' );

			case 'contact_tag_removed':
				return __( 'Tag removed from the contact.', 'leadloop' );

			case 'tag_saved':
				return __( 'Tag saved.', 'leadloop' );

			case 'tag_invalid':
				return __( 'Please enter at least one tag name.', 'leadloop' );

			case 'tag_deleted':
				return __( 'Tag deleted.', 'leadloop' );

			case 'tag_missing':
				return __( 'That tag no longer exists.', 'leadloop' );

			case 'workflow_deleted':
				return __( 'Workflow deleted.', 'leadloop' );

			case 'workflow_missing':
				return __( 'That workflow no longer exists.', 'leadloop' );

			case 'workflow_enabled':
				return __( 'Workflow switched on.', 'leadloop' );

			case 'workflow_disabled':
				return __( 'Workflow switched off. Contacts that are waiting in it stop when their wait ends.', 'leadloop' );

			default:
				return '';
		}
	}

	/**
	 * Returns the Dashicons class that represents the current LeadLoop screen.
	 *
	 * @return string
	 */
	private static function page_icon() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only display parameter.
		$page  = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';
		$icons = array(
			'leadloop-submissions' => 'dashicons-email-alt',
			'leadloop-contacts'    => 'dashicons-groups',
			'leadloop-tags'        => 'dashicons-tag',
			'leadloop-workflows'   => 'dashicons-randomize',
		);

		return $icons[ $page ] ?? 'dashicons-feedback';
	}

	/**
	 * Prints the page header: title, help popover, caption and an optional action button.
	 *
	 * @param string $title        Page title.
	 * @param string $caption      One-line description shown under the title.
	 * @param string $help_text    Longer explanation shown in the help popover.
	 * @param string $action_url   URL of the header button, if any.
	 * @param string $action_label Label of the header button.
	 */
	public static function render_header( $title, $caption, $help_text, $action_url = '', $action_label = '' ) {
		?>
		<hr class="wp-header-end">
		<?php self::render_notice(); ?>
		<div class="leadloop-header">
			<div class="leadloop-header__main">
				<span class="dashicons <?php echo esc_attr( self::page_icon() ); ?> leadloop-header__icon" aria-hidden="true"></span>
				<div class="leadloop-header__text">
					<div class="leadloop-header__title">
						<h1><?php echo esc_html( $title ); ?></h1>
						<div class="leadloop-help">
							<button type="button" class="leadloop-help__toggle" aria-expanded="false" aria-controls="leadloop-help-popover" aria-label="<?php esc_attr_e( 'What is this?', 'leadloop' ); ?>">?</button>
							<div class="leadloop-help__popover" id="leadloop-help-popover" role="note" hidden><?php echo esc_html( $help_text ); ?></div>
						</div>
					</div>
					<p class="leadloop-header__caption"><?php echo esc_html( $caption ); ?></p>
				</div>
			</div>
			<?php if ( $action_url ) : ?>
				<a class="button button-primary leadloop-button" href="<?php echo esc_url( $action_url ); ?>"><?php echo esc_html( $action_label ); ?></a>
			<?php endif; ?>
		</div>
		<?php
	}

	/**
	 * Prints an empty-state card.
	 *
	 * @param string $heading      Heading.
	 * @param string $text         Supporting text.
	 * @param string $action_url   URL of the call-to-action button, if any.
	 * @param string $action_label Label of the call-to-action button.
	 */
	public static function render_empty_state( $heading, $text, $action_url = '', $action_label = '' ) {
		?>
		<div class="leadloop-card leadloop-empty">
			<span class="dashicons <?php echo esc_attr( self::page_icon() ); ?> leadloop-empty__icon" aria-hidden="true"></span>
			<h2><?php echo esc_html( $heading ); ?></h2>
			<p><?php echo esc_html( $text ); ?></p>
			<?php if ( $action_url ) : ?>
				<a class="button button-primary leadloop-button" href="<?php echo esc_url( $action_url ); ?>"><?php echo esc_html( $action_label ); ?></a>
			<?php endif; ?>
		</div>
		<?php
	}

	/**
	 * Renders the forms list.
	 */
	public static function render_forms_page() {
		$forms = LeadLoop_Forms::all();

		echo '<div class="wrap leadloop-admin">';

		self::render_header(
			__( 'Forms', 'leadloop' ),
			__( 'Build a form, copy its shortcode and paste it into any page or post.', 'leadloop' ),
			__( 'LeadLoop lets you build forms with drag and drop. Each form gets a shortcode you can place anywhere on your site. Every submission is saved here and can be emailed to you and to the person who filled in the form.', 'leadloop' ),
			self::builder_url(),
			__( 'Add New Form', 'leadloop' )
		);

		if ( ! $forms ) {
			self::render_empty_state(
				__( 'No forms yet', 'leadloop' ),
				__( 'Create a form, add the fields you need and place it on your site with a shortcode.', 'leadloop' ),
				self::builder_url(),
				__( 'Create your first form', 'leadloop' )
			);
			echo '</div>';
			return;
		}
		?>
		<div class="leadloop-card leadloop-card--flush">
			<table class="leadloop-table">
				<thead>
					<tr>
						<th scope="col"><?php esc_html_e( 'Form', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Shortcode', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Submissions', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Created', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Actions', 'leadloop' ); ?></th>
					</tr>
				</thead>
				<tbody>
					<?php
					foreach ( $forms as $form_post ) {
						self::render_form_row( $form_post );
					}
					?>
				</tbody>
			</table>
		</div>
		<?php
		echo '</div>';
	}

	/**
	 * Prints one row of the forms list.
	 *
	 * @param WP_Post $form_post Form post.
	 */
	private static function render_form_row( WP_Post $form_post ) {
		$form_id         = (int) $form_post->ID;
		$shortcode       = sprintf( '[%s id="%d"]', LeadLoop_Renderer::SHORTCODE, $form_id );
		$shortcode_id    = 'leadloop-shortcode-' . $form_id;
		$submissions_url = self::submissions_url( $form_id );
		$count           = LeadLoop_Submissions::count( $form_id );
		?>
		<tr>
			<td data-label="<?php esc_attr_e( 'Form', 'leadloop' ); ?>">
				<a class="leadloop-table__title" href="<?php echo esc_url( self::builder_url( $form_id ) ); ?>"><?php echo esc_html( $form_post->post_title ); ?></a>
			</td>
			<td data-label="<?php esc_attr_e( 'Shortcode', 'leadloop' ); ?>">
				<div class="leadloop-shortcode">
					<input type="text" readonly class="leadloop-shortcode__input" id="<?php echo esc_attr( $shortcode_id ); ?>" value="<?php echo esc_attr( $shortcode ); ?>" aria-label="<?php esc_attr_e( 'Shortcode', 'leadloop' ); ?>">
					<button type="button" class="button leadloop-shortcode__copy" data-leadloop-copy="<?php echo esc_attr( $shortcode_id ); ?>" data-copied-label="<?php esc_attr_e( 'Copied', 'leadloop' ); ?>"><?php esc_html_e( 'Copy', 'leadloop' ); ?></button>
				</div>
			</td>
			<td data-label="<?php esc_attr_e( 'Submissions', 'leadloop' ); ?>">
				<a class="leadloop-count" href="<?php echo esc_url( $submissions_url ); ?>"><?php echo esc_html( number_format_i18n( $count ) ); ?></a>
			</td>
			<td data-label="<?php esc_attr_e( 'Created', 'leadloop' ); ?>"><?php echo esc_html( get_the_date( '', $form_post ) ); ?></td>
			<td data-label="<?php esc_attr_e( 'Actions', 'leadloop' ); ?>">
				<div class="leadloop-actions">
					<a href="<?php echo esc_url( self::builder_url( $form_id ) ); ?>"><?php esc_html_e( 'Edit', 'leadloop' ); ?></a>
					<a href="<?php echo esc_url( $submissions_url ); ?>"><?php esc_html_e( 'View submissions', 'leadloop' ); ?></a>
					<a class="leadloop-danger" href="<?php echo esc_url( self::delete_url( 'leadloop_delete_form', 'form_id', $form_id ) ); ?>" data-leadloop-confirm="<?php esc_attr_e( 'Delete this form and all of its submissions? This cannot be undone.', 'leadloop' ); ?>"><?php esc_html_e( 'Delete', 'leadloop' ); ?></a>
				</div>
			</td>
		</tr>
		<?php
	}

	/**
	 * Renders the builder shell. The builder script draws the interface inside it.
	 */
	public static function render_builder_page() {
		if ( ! self::requested_builder_form() ) {
			printf(
				'<div class="wrap"><div class="notice notice-error"><p>%s <a href="%s">%s</a></p></div></div>',
				esc_html__( 'This form does not exist.', 'leadloop' ),
				esc_url( admin_url( 'admin.php?page=' . self::PAGE_FORMS ) ),
				esc_html__( 'Back to all forms', 'leadloop' )
			);
			return;
		}

		// The heading and header-end marker keep notices from other plugins above the builder instead of inside it.
		printf(
			'<div class="wrap leadloop-builder-wrap"><h1 class="screen-reader-text">%s</h1><hr class="wp-header-end"><div id="leadloop-builder"></div></div>',
			esc_html__( 'Form Builder', 'leadloop' )
		);
	}

	/**
	 * Renders the submissions list or the detail view of one submission.
	 */
	public static function render_submissions_page() {
		$submission_id = self::query_id( 'submission' );
		$form_titles   = self::form_titles();

		echo '<div class="wrap leadloop-admin">';

		self::render_header(
			__( 'Submissions', 'leadloop' ),
			__( 'Everything people have sent through your forms, newest first.', 'leadloop' ),
			__( 'Each time someone submits a form, a copy of their answers is saved here. Open a submission to read it in full, or delete the ones you no longer need.', 'leadloop' )
		);

		if ( $submission_id ) {
			self::render_submission_detail( $submission_id, $form_titles );
		} else {
			self::render_submissions_list( $form_titles );
		}

		echo '</div>';
	}

	/**
	 * Prints the submissions list with its form filter.
	 *
	 * @param array $form_titles Form titles keyed by form ID.
	 */
	private static function render_submissions_list( array $form_titles ) {
		$form_id = self::query_id( 'form_id' );

		if ( ! LeadLoop_Submissions::count() ) {
			self::render_empty_state(
				__( 'No submissions yet', 'leadloop' ),
				__( 'Submissions will appear here as soon as someone fills in one of your forms.', 'leadloop' )
			);
			return;
		}

		$table = new LeadLoop_Submissions_Table( $form_id, $form_titles );
		$table->prepare_items();
		?>
		<form method="get" class="leadloop-filter">
			<input type="hidden" name="page" value="<?php echo esc_attr( self::PAGE_SUBMISSIONS ); ?>">
			<label for="leadloop-filter-form"><?php esc_html_e( 'Show submissions from', 'leadloop' ); ?></label>
			<select name="form_id" id="leadloop-filter-form">
				<option value="0"><?php esc_html_e( 'All forms', 'leadloop' ); ?></option>
				<?php foreach ( $form_titles as $listed_form_id => $form_title ) : ?>
					<option value="<?php echo esc_attr( $listed_form_id ); ?>" <?php selected( $form_id, (int) $listed_form_id ); ?>><?php echo esc_html( $form_title ); ?></option>
				<?php endforeach; ?>
			</select>
			<button type="submit" class="button"><?php esc_html_e( 'Filter', 'leadloop' ); ?></button>
			<?php if ( $form_id ) : ?>
				<a class="button leadloop-filter__export" href="<?php echo esc_url( self::export_url( 'leadloop_export_submissions', array( 'form_id' => $form_id ) ) ); ?>"><?php esc_html_e( 'Export CSV', 'leadloop' ); ?></a>
			<?php else : ?>
				<button type="button" class="button leadloop-filter__export" disabled title="<?php esc_attr_e( 'Choose a form first', 'leadloop' ); ?>"><?php esc_html_e( 'Export CSV', 'leadloop' ); ?></button>
				<span class="leadloop-muted"><?php esc_html_e( 'Choose a form first to export its submissions.', 'leadloop' ); ?></span>
			<?php endif; ?>
		</form>

		<form method="post" class="leadloop-card leadloop-card--flush leadloop-list" data-leadloop-bulk-confirm="<?php esc_attr_e( 'Delete the selected submissions? This cannot be undone.', 'leadloop' ); ?>">
			<?php $table->display(); ?>
		</form>
		<?php
	}

	/**
	 * Prints the detail view of one submission.
	 *
	 * @param int   $submission_id Submission ID.
	 * @param array $form_titles   Form titles keyed by form ID.
	 */
	private static function render_submission_detail( $submission_id, array $form_titles ) {
		$submission = LeadLoop_Submissions::get( $submission_id );

		if ( ! $submission ) {
			self::render_empty_state(
				__( 'Submission not found', 'leadloop' ),
				__( 'It may have been deleted.', 'leadloop' ),
				self::submissions_url(),
				__( 'Back to submissions', 'leadloop' )
			);
			return;
		}

		$form_title = $form_titles[ $submission['form_id'] ] ?? __( '(deleted form)', 'leadloop' );
		$contact    = $submission['contact_id'] ? LeadLoop_Contacts::get( $submission['contact_id'] ) : null;
		?>
		<div class="leadloop-card leadloop-detail">
			<div class="leadloop-detail__top">
				<a class="button" href="<?php echo esc_url( self::submissions_url() ); ?>">&larr; <?php esc_html_e( 'Back to submissions', 'leadloop' ); ?></a>
				<a class="button leadloop-danger" href="<?php echo esc_url( self::submission_delete_url( $submission['id'] ) ); ?>" data-leadloop-confirm="<?php esc_attr_e( 'Delete this submission? This cannot be undone.', 'leadloop' ); ?>"><?php esc_html_e( 'Delete', 'leadloop' ); ?></a>
			</div>

			<dl class="leadloop-meta">
				<div>
					<dt><?php esc_html_e( 'Form', 'leadloop' ); ?></dt>
					<dd><?php echo esc_html( $form_title ); ?></dd>
				</div>
				<div>
					<dt><?php esc_html_e( 'Submitted', 'leadloop' ); ?></dt>
					<dd><?php echo esc_html( self::format_date( $submission['created_at'] ) ); ?></dd>
				</div>
				<?php if ( $contact ) : ?>
					<div>
						<dt><?php esc_html_e( 'Contact', 'leadloop' ); ?></dt>
						<dd><a href="<?php echo esc_url( LeadLoop_Contacts_Admin::contact_url( $contact['id'] ) ); ?>"><?php echo esc_html( LeadLoop_Contacts_Admin::contact_label( $contact ) ); ?></a></dd>
					</div>
				<?php endif; ?>
				<?php if ( '' !== $submission['page_url'] ) : ?>
					<div>
						<dt><?php esc_html_e( 'Page', 'leadloop' ); ?></dt>
						<dd><a href="<?php echo esc_url( $submission['page_url'] ); ?>" target="_blank" rel="noopener noreferrer"><?php echo esc_html( $submission['page_url'] ); ?></a></dd>
					</div>
				<?php endif; ?>
			</dl>

			<table class="leadloop-answers">
				<tbody>
					<?php foreach ( $submission['entry'] as $answer ) : ?>
						<tr>
							<th scope="row"><?php echo esc_html( $answer['label'] ?? '' ); ?></th>
							<td>
								<?php
								$value = (string) ( $answer['value'] ?? '' );
								echo '' !== $value ? nl2br( esc_html( $value ) ) : '<span class="leadloop-muted">&mdash;</span>';
								?>
							</td>
						</tr>
					<?php endforeach; ?>
				</tbody>
			</table>
		</div>
		<?php
	}
}
