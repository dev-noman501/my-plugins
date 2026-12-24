<?php
/**
 * List table for form submissions.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

if ( ! class_exists( 'WP_List_Table' ) ) {
	require_once ABSPATH . 'wp-admin/includes/class-wp-list-table.php';
}

/**
 * Paginated submissions table with a bulk delete action.
 */
class LeadLoop_Submissions_Table extends WP_List_Table {

	const PLURAL          = 'submissions';
	const PER_PAGE        = 20;
	const SUMMARY_ANSWERS = 3;
	const SUMMARY_LENGTH  = 60;

	/**
	 * Form ID to filter by, or 0 for all forms.
	 *
	 * @var int
	 */
	private $form_id;

	/**
	 * Form titles keyed by form ID.
	 *
	 * @var array
	 */
	private $form_titles;

	/**
	 * Sets up the table.
	 *
	 * @param int   $form_id     Form ID to filter by, or 0 for all forms.
	 * @param array $form_titles Form titles keyed by form ID.
	 */
	public function __construct( $form_id, array $form_titles ) {
		parent::__construct(
			array(
				'singular' => 'submission',
				'plural'   => self::PLURAL,
				'ajax'     => false,
			)
		);

		$this->form_id     = (int) $form_id;
		$this->form_titles = $form_titles;
	}

	/**
	 * Column headings.
	 *
	 * @return array
	 */
	public function get_columns() {
		return array(
			'cb'      => '<input type="checkbox">',
			'summary' => __( 'Summary', 'leadloop' ),
			'form'    => __( 'Form', 'leadloop' ),
			'date'    => __( 'Date', 'leadloop' ),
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
	 * Loads the rows of the current page.
	 */
	public function prepare_items() {
		$this->_column_headers = array( $this->get_columns(), array(), array(), 'summary' );
		$this->items           = LeadLoop_Submissions::query( $this->form_id, self::PER_PAGE, $this->get_pagenum() );

		$this->set_pagination_args(
			array(
				'total_items' => LeadLoop_Submissions::count( $this->form_id ),
				'per_page'    => self::PER_PAGE,
			)
		);
	}

	/**
	 * Message shown when the current filter has no rows.
	 */
	public function no_items() {
		esc_html_e( 'No submissions found for this form.', 'leadloop' );
	}

	/**
	 * Checkbox column.
	 *
	 * @param array $submission Submission row.
	 * @return string
	 */
	protected function column_cb( $submission ) {
		return sprintf(
			'<label class="screen-reader-text" for="leadloop-submission-%1$d">%2$s</label><input type="checkbox" id="leadloop-submission-%1$d" name="submission[]" value="%1$d">',
			$submission['id'],
			esc_html__( 'Select submission', 'leadloop' )
		);
	}

	/**
	 * Summary column: the first answers and the row actions.
	 *
	 * @param array $submission Submission row.
	 * @return string
	 */
	protected function column_summary( $submission ) {
		$view_url = LeadLoop_Admin::submission_view_url( $submission['id'] );
		$parts    = array();

		foreach ( $submission['entry'] as $answer ) {
			$value = trim( (string) ( $answer['value'] ?? '' ) );

			if ( '' === $value ) {
				continue;
			}

			$parts[] = sprintf(
				'<span class="leadloop-summary__item"><strong>%s:</strong> %s</span>',
				esc_html( $answer['label'] ?? '' ),
				esc_html( wp_html_excerpt( $value, self::SUMMARY_LENGTH, '…' ) )
			);

			if ( count( $parts ) >= self::SUMMARY_ANSWERS ) {
				break;
			}
		}

		$summary = $parts ? implode( ' ', $parts ) : esc_html__( '(empty submission)', 'leadloop' );

		$actions = array(
			'view'   => sprintf( '<a href="%s">%s</a>', esc_url( $view_url ), esc_html__( 'View', 'leadloop' ) ),
			'delete' => sprintf(
				'<a class="leadloop-danger" href="%s" data-leadloop-confirm="%s">%s</a>',
				esc_url( LeadLoop_Admin::submission_delete_url( $submission['id'] ) ),
				esc_attr__( 'Delete this submission? This cannot be undone.', 'leadloop' ),
				esc_html__( 'Delete', 'leadloop' )
			),
		);

		return sprintf( '<a class="leadloop-summary" href="%s">%s</a>%s', esc_url( $view_url ), $summary, $this->row_actions( $actions ) );
	}

	/**
	 * Form column.
	 *
	 * @param array $submission Submission row.
	 * @return string
	 */
	protected function column_form( $submission ) {
		return esc_html( $this->form_titles[ $submission['form_id'] ] ?? __( '(deleted form)', 'leadloop' ) );
	}

	/**
	 * Date column.
	 *
	 * @param array $submission Submission row.
	 * @return string
	 */
	protected function column_date( $submission ) {
		return esc_html( LeadLoop_Admin::format_date( $submission['created_at'] ) );
	}
}
