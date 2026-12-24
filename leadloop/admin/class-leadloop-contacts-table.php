<?php
/**
 * List table for contacts.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

if ( ! class_exists( 'WP_List_Table' ) ) {
	require_once ABSPATH . 'wp-admin/includes/class-wp-list-table.php';
}

/**
 * Paginated contacts table with search, a tag filter and a bulk delete action.
 */
class LeadLoop_Contacts_Table extends WP_List_Table {

	const PLURAL   = 'contacts';
	const PER_PAGE = 20;

	/**
	 * Active "search" and "tag_id" filters.
	 *
	 * @var array
	 */
	private $filters;

	/**
	 * Tags of the contacts on the current page, grouped by contact ID.
	 *
	 * @var array
	 */
	private $tags_by_contact = array();

	/**
	 * Sets up the table.
	 *
	 * @param array $filters Active "search" and "tag_id" filters.
	 */
	public function __construct( array $filters ) {
		parent::__construct(
			array(
				'singular' => 'contact',
				'plural'   => self::PLURAL,
				'ajax'     => false,
			)
		);

		$this->filters = $filters;
	}

	/**
	 * Column headings.
	 *
	 * @return array
	 */
	public function get_columns() {
		return array(
			'cb'    => '<input type="checkbox">',
			'name'  => __( 'Name', 'leadloop' ),
			'email' => __( 'Email', 'leadloop' ),
			'phone' => __( 'Phone', 'leadloop' ),
			'tags'  => __( 'Tags', 'leadloop' ),
			'added' => __( 'Added', 'leadloop' ),
		);
	}

	/**
	 * Bulk actions.
	 *
	 * @return array
	 */
	protected function get_bulk_actions() {
		return array( 'delete' => __( 'Delete', 'leadloop' ) );
	}

	/**
	 * Loads the rows of the current page and their tags.
	 */
	public function prepare_items() {
		$this->_column_headers = array( $this->get_columns(), array(), array(), 'name' );
		$this->items           = LeadLoop_Contacts::query( $this->filters, self::PER_PAGE, $this->get_pagenum() );
		$this->tags_by_contact = LeadLoop_Tags::for_contacts( wp_list_pluck( $this->items, 'id' ) );

		$this->set_pagination_args(
			array(
				'total_items' => LeadLoop_Contacts::count( $this->filters ),
				'per_page'    => self::PER_PAGE,
			)
		);
	}

	/**
	 * Message shown when the current filter has no rows.
	 */
	public function no_items() {
		esc_html_e( 'No contacts match your search.', 'leadloop' );
	}

	/**
	 * Checkbox column.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	protected function column_cb( $contact ) {
		return sprintf(
			'<label class="screen-reader-text" for="leadloop-contact-%1$d">%2$s</label><input type="checkbox" id="leadloop-contact-%1$d" name="contact[]" value="%1$d">',
			$contact['id'],
			esc_html__( 'Select contact', 'leadloop' )
		);
	}

	/**
	 * Name column with the row actions.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	protected function column_name( $contact ) {
		$view_url = LeadLoop_Contacts_Admin::contact_url( $contact['id'] );
		$name     = '' !== $contact['name'] ? $contact['name'] : __( '(no name)', 'leadloop' );

		$actions = array(
			'view'   => sprintf( '<a href="%s">%s</a>', esc_url( $view_url ), esc_html__( 'View', 'leadloop' ) ),
			'delete' => sprintf(
				'<a class="leadloop-danger" href="%s" data-leadloop-confirm="%s">%s</a>',
				esc_url( LeadLoop_Admin::delete_url( 'leadloop_delete_contact', 'contact', $contact['id'] ) ),
				esc_attr__( 'Delete this contact? Their submissions are kept. This cannot be undone.', 'leadloop' ),
				esc_html__( 'Delete', 'leadloop' )
			),
		);

		$initial_source = '' !== $contact['name'] ? $contact['name'] : $contact['email'];
		$initial        = '' !== $initial_source ? mb_substr( $initial_source, 0, 1 ) : '#';

		return sprintf(
			'<div class="leadloop-person"><span class="leadloop-avatar" aria-hidden="true">%s</span><div class="leadloop-person__text"><a class="leadloop-table__title" href="%s">%s</a>%s</div></div>',
			esc_html( $initial ),
			esc_url( $view_url ),
			esc_html( $name ),
			$this->row_actions( $actions )
		);
	}

	/**
	 * Email column.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	protected function column_email( $contact ) {
		if ( '' === $contact['email'] ) {
			return '<span class="leadloop-muted">&mdash;</span>';
		}

		return sprintf( '<a href="%s">%s</a>', esc_url( 'mailto:' . $contact['email'] ), esc_html( $contact['email'] ) );
	}

	/**
	 * Phone column.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	protected function column_phone( $contact ) {
		return '' !== $contact['phone'] ? esc_html( $contact['phone'] ) : '<span class="leadloop-muted">&mdash;</span>';
	}

	/**
	 * Tags column: one chip per tag, linking to the list filtered by that tag.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	protected function column_tags( $contact ) {
		$chips = '';

		foreach ( $this->tags_by_contact[ $contact['id'] ] ?? array() as $tag ) {
			$chips .= sprintf(
				'<a class="leadloop-chip" href="%s">%s</a>',
				esc_url( LeadLoop_Contacts_Admin::contacts_url( array( 'tag_id' => $tag['id'] ) ) ),
				esc_html( $tag['name'] )
			);
		}

		return '' !== $chips ? '<span class="leadloop-chips">' . $chips . '</span>' : '<span class="leadloop-muted">&mdash;</span>';
	}

	/**
	 * Added column.
	 *
	 * @param array $contact Contact row.
	 * @return string
	 */
	protected function column_added( $contact ) {
		return esc_html( LeadLoop_Admin::format_date( $contact['created_at'] ) );
	}
}
