<?php
/**
 * Stores and loads form submissions.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Submission repository.
 */
class LeadLoop_Submissions {

	const MAX_URL_LENGTH = 2083;

	/**
	 * Returns the submissions table name.
	 *
	 * @return string
	 */
	public static function table_name() {
		global $wpdb;

		return $wpdb->prefix . 'leadloop_submissions';
	}

	/**
	 * Saves a submission.
	 *
	 * @param int    $form_id    Form ID.
	 * @param array  $entry      List of answered fields (id, label, type, value).
	 * @param string $page_url   URL of the page the form was submitted from.
	 * @param int    $contact_id Contact the submission belongs to, or 0 for none.
	 * @return int Submission ID, or 0 on failure.
	 */
	public static function insert( $form_id, array $entry, $page_url, $contact_id = 0 ) {
		global $wpdb;

		$page_url = esc_url_raw( $page_url );

		// A URL that does not fit the column is left out so the submission is still saved.
		if ( strlen( $page_url ) > self::MAX_URL_LENGTH ) {
			$page_url = '';
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
		$inserted = $wpdb->insert(
			self::table_name(),
			array(
				'form_id'    => (int) $form_id,
				'contact_id' => (int) $contact_id,
				'entry'      => wp_json_encode( $entry ),
				'page_url'   => $page_url,
				'created_at' => current_time( 'mysql', true ),
			),
			array( '%d', '%d', '%s', '%s', '%s' )
		);

		return $inserted ? (int) $wpdb->insert_id : 0;
	}

	/**
	 * Loads one submission.
	 *
	 * @param int $submission_id Submission ID.
	 * @return array|null
	 */
	public static function get( $submission_id ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", $submission_id ), ARRAY_A );

		return $row ? self::hydrate( $row ) : null;
	}

	/**
	 * Lists submissions, newest first.
	 *
	 * @param int $form_id  Form ID, or 0 for all forms.
	 * @param int $per_page Rows per page.
	 * @param int $page     Page number, starting at 1.
	 * @return array
	 */
	public static function query( $form_id, $per_page, $page ) {
		global $wpdb;

		$table  = self::table_name();
		$offset = max( 0, ( (int) $page - 1 ) * (int) $per_page );

		if ( $form_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE form_id = %d ORDER BY id DESC LIMIT %d OFFSET %d", $form_id, $per_page, $offset ), ARRAY_A );
		} else {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} ORDER BY id DESC LIMIT %d OFFSET %d", $per_page, $offset ), ARRAY_A );
		}

		return array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() );
	}

	/**
	 * Lists every submission of a form, oldest first, for export.
	 *
	 * @param int $form_id Form ID.
	 * @return array
	 */
	public static function all_for_form( $form_id ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE form_id = %d ORDER BY id ASC", $form_id ), ARRAY_A );

		return array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() );
	}

	/**
	 * Lists the submissions of a contact, newest first.
	 *
	 * @param int $contact_id Contact ID.
	 * @return array
	 */
	public static function for_contact( $contact_id ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE contact_id = %d ORDER BY id DESC", $contact_id ), ARRAY_A );

		return array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() );
	}

	/**
	 * Lists the submissions in which an email field holds the given address,
	 * whether or not they are linked to a contact.
	 *
	 * @param string $email Email address.
	 * @return array
	 */
	public static function with_email( $email ) {
		global $wpdb;

		$email = LeadLoop_Contacts::normalize_email( $email );

		if ( '' === $email ) {
			return array();
		}

		$table = self::table_name();
		$like  = '%' . $wpdb->esc_like( trim( wp_json_encode( $email ), '"' ) ) . '%';

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE entry LIKE %s ORDER BY id DESC", $like ), ARRAY_A );

		// The LIKE only narrows the rows down; the address must be the value of an email field.
		return array_values(
			array_filter(
				array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() ),
				static function ( $submission ) use ( $email ) {
					foreach ( $submission['entry'] as $answer ) {
						if ( 'email' === ( $answer['type'] ?? '' ) && LeadLoop_Contacts::normalize_email( $answer['value'] ?? '' ) === $email ) {
							return true;
						}
					}

					return false;
				}
			)
		);
	}

	/**
	 * Links a submission to its contact.
	 *
	 * @param int $submission_id Submission ID.
	 * @param int $contact_id    Contact ID.
	 */
	public static function set_contact( $submission_id, $contact_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->update( self::table_name(), array( 'contact_id' => (int) $contact_id ), array( 'id' => (int) $submission_id ), array( '%d' ), array( '%d' ) );
	}

	/**
	 * Unlinks the submissions of a contact that is being deleted.
	 *
	 * @param int $contact_id Contact ID.
	 */
	public static function detach_contact( $contact_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->update( self::table_name(), array( 'contact_id' => 0 ), array( 'contact_id' => (int) $contact_id ), array( '%d' ), array( '%d' ) );
	}

	/**
	 * Counts submissions.
	 *
	 * @param int $form_id Form ID, or 0 for all forms.
	 * @return int
	 */
	public static function count( $form_id = 0 ) {
		global $wpdb;

		$table = self::table_name();

		if ( $form_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE form_id = %d", $form_id ) );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table}" );
	}

	/**
	 * Deletes submissions by ID.
	 *
	 * @param int[] $submission_ids Submission IDs.
	 * @return int Number of rows deleted.
	 */
	public static function delete( array $submission_ids ) {
		global $wpdb;

		$deleted = 0;

		foreach ( array_filter( array_map( 'absint', $submission_ids ) ) as $submission_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$deleted += (int) $wpdb->delete( self::table_name(), array( 'id' => $submission_id ), array( '%d' ) );
		}

		return $deleted;
	}

	/**
	 * Deletes every submission of a form.
	 *
	 * @param int $form_id Form ID.
	 */
	public static function delete_by_form( $form_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->delete( self::table_name(), array( 'form_id' => (int) $form_id ), array( '%d' ) );
	}

	/**
	 * Converts a database row into a typed submission array.
	 *
	 * @param array $row Database row.
	 * @return array
	 */
	private static function hydrate( array $row ) {
		$entry = json_decode( $row['entry'], true );

		return array(
			'id'         => (int) $row['id'],
			'form_id'    => (int) $row['form_id'],
			'contact_id' => (int) ( $row['contact_id'] ?? 0 ),
			'entry'      => is_array( $entry ) ? $entry : array(),
			'page_url'   => $row['page_url'],
			'created_at' => $row['created_at'],
		);
	}
}
