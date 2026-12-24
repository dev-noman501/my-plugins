<?php
/**
 * Stores and loads contacts.
 *
 * A contact is one person, matched by email address first and phone number second.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Contact repository.
 */
class LeadLoop_Contacts {

	/**
	 * Returns the contacts table name.
	 *
	 * @return string
	 */
	public static function table_name() {
		global $wpdb;

		return $wpdb->prefix . 'leadloop_contacts';
	}

	/**
	 * Loads one contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @return array|null
	 */
	public static function get( $contact_id ) {
		return self::find_by( 'id', (int) $contact_id, '%d' );
	}

	/**
	 * Finds a contact by email address.
	 *
	 * @param string $email Email address.
	 * @return array|null
	 */
	public static function find_by_email( $email ) {
		$email = self::normalize_email( $email );

		return '' === $email ? null : self::find_by( 'email', $email, '%s' );
	}

	/**
	 * Finds a contact by phone number.
	 *
	 * @param string $phone Phone number in any format.
	 * @return array|null
	 */
	public static function find_by_phone( $phone ) {
		$phone = self::normalize_phone( $phone );

		return '' === $phone ? null : self::find_by( 'phone', $phone, '%s' );
	}

	/**
	 * Creates a contact, or updates the existing one with the same email or phone.
	 *
	 * Empty values never overwrite stored ones.
	 *
	 * @param array $details   Name, email and phone. At least an email or a phone is required.
	 * @param array $tag_names Tags to put on the contact. A new contact gets them before
	 *                         "leadloop_contact_created" fires, so listeners can see them.
	 * @return array {
	 *     @type int  $id      Contact ID, or 0 when there is no email and no phone.
	 *     @type bool $created Whether a new contact was created.
	 * }
	 */
	public static function upsert( array $details, array $tag_names = array() ) {
		global $wpdb;

		$details = self::clean_details( $details );
		$result  = array(
			'id'      => 0,
			'created' => false,
		);

		if ( '' === $details['email'] && '' === $details['phone'] ) {
			return $result;
		}

		$existing = self::find_by_email( $details['email'] );

		if ( ! $existing ) {
			$same_phone = self::find_by_phone( $details['phone'] );

			// A phone match counts only when it cannot belong to someone with a different email address.
			if ( $same_phone && ( '' === $details['email'] || '' === $same_phone['email'] ) ) {
				$existing = $same_phone;
			}
		}

		$now = current_time( 'mysql', true );

		if ( $existing ) {
			$changes = array_filter(
				$details,
				static function ( $value ) {
					return '' !== $value;
				}
			);

			$changes['updated_at'] = $now;

			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$wpdb->update( self::table_name(), $changes, array( 'id' => $existing['id'] ) );

			$result['id'] = $existing['id'];

			LeadLoop_Tags::add_names_to_contact( $result['id'], $tag_names );

			return $result;
		}

		$details['created_at'] = $now;
		$details['updated_at'] = $now;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		if ( $wpdb->insert( self::table_name(), $details ) ) {
			$result['id']      = (int) $wpdb->insert_id;
			$result['created'] = true;

			LeadLoop_Tags::add_names_to_contact( $result['id'], $tag_names );

			/**
			 * Fires after a new contact is created.
			 *
			 * @param int   $contact_id Contact ID.
			 * @param array $details    Name, email and phone.
			 */
			do_action( 'leadloop_contact_created', $result['id'], $details );
		}

		return $result;
	}

	/**
	 * Saves edits to a contact made in the admin.
	 *
	 * @param int   $contact_id Contact ID.
	 * @param array $details    Name, email and phone.
	 * @return true|WP_Error
	 */
	public static function update( $contact_id, array $details ) {
		global $wpdb;

		$contact_id = (int) $contact_id;
		$details    = self::clean_details( $details );

		$current = self::get( $contact_id );

		if ( ! $current ) {
			return new WP_Error( 'leadloop_contact_not_found', __( 'Contact not found.', 'leadloop' ) );
		}

		if ( '' === $details['email'] && '' === $details['phone'] ) {
			return new WP_Error( 'leadloop_contact_empty', __( 'A contact needs an email address or a phone number.', 'leadloop' ) );
		}

		// Only a detail that was changed is checked, so a contact that already shares a phone number stays editable.
		$others = array(
			$details['email'] !== $current['email'] ? self::find_by_email( $details['email'] ) : null,
			$details['phone'] !== $current['phone'] ? self::find_by_phone( $details['phone'] ) : null,
		);

		foreach ( $others as $other_contact ) {
			if ( $other_contact && $other_contact['id'] !== $contact_id ) {
				return new WP_Error( 'leadloop_contact_duplicate', __( 'Another contact already uses this email address or phone number.', 'leadloop' ) );
			}
		}

		$details['updated_at'] = current_time( 'mysql', true );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->update( self::table_name(), $details, array( 'id' => $contact_id ) );

		return true;
	}

	/**
	 * Deletes contacts. Their submissions are kept but no longer linked to a contact.
	 *
	 * @param int[] $contact_ids Contact IDs.
	 * @return int Number of contacts deleted.
	 */
	public static function delete( array $contact_ids ) {
		global $wpdb;

		$deleted = 0;

		foreach ( array_filter( array_map( 'absint', $contact_ids ) ) as $contact_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			if ( $wpdb->delete( self::table_name(), array( 'id' => $contact_id ), array( '%d' ) ) ) {
				++$deleted;
				LeadLoop_Tags::remove_all_from_contact( $contact_id );
				LeadLoop_Submissions::detach_contact( $contact_id );
				LeadLoop_Workflow_Runs::delete_by_contact( $contact_id );
			}
		}

		return $deleted;
	}

	/**
	 * Lists contacts, newest first.
	 *
	 * @param array $filters  Optional "search" text and "tag_id".
	 * @param int   $per_page Rows per page. Zero returns every match.
	 * @param int   $page     Page number, starting at 1.
	 * @return array
	 */
	public static function query( array $filters, $per_page, $page = 1 ) {
		global $wpdb;

		$where = self::where_clause( $filters );
		$sql   = 'SELECT c.* FROM ' . self::table_name() . ' c ' . $where['sql'] . ' ORDER BY c.id DESC';
		$args  = $where['args'];

		if ( $per_page > 0 ) {
			$sql   .= ' LIMIT %d OFFSET %d';
			$args[] = (int) $per_page;
			$args[] = max( 0, ( (int) $page - 1 ) * (int) $per_page );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared -- Table names are internal; values are prepared below.
		$rows = $wpdb->get_results( $args ? $wpdb->prepare( $sql, $args ) : $sql, ARRAY_A );

		return array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() );
	}

	/**
	 * Counts contacts.
	 *
	 * @param array $filters Optional "search" text and "tag_id".
	 * @return int
	 */
	public static function count( array $filters = array() ) {
		global $wpdb;

		$where = self::where_clause( $filters );
		$sql   = 'SELECT COUNT(*) FROM ' . self::table_name() . ' c ' . $where['sql'];

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared -- Table names are internal; values are prepared below.
		return (int) $wpdb->get_var( $where['args'] ? $wpdb->prepare( $sql, $where['args'] ) : $sql );
	}

	/**
	 * Lower-cases and validates an email address.
	 *
	 * @param string $email Raw email address.
	 * @return string Clean address, or an empty string when invalid.
	 */
	public static function normalize_email( $email ) {
		$email = strtolower( sanitize_email( (string) $email ) );

		return is_email( $email ) ? $email : '';
	}

	/**
	 * Reduces a phone number to digits with an optional leading plus sign,
	 * so the same number matches however it was typed.
	 *
	 * @param string $phone Raw phone number.
	 * @return string
	 */
	public static function normalize_phone( $phone ) {
		$phone  = trim( (string) $phone );
		$digits = preg_replace( '/\D+/', '', $phone );

		if ( '' === $digits ) {
			return '';
		}

		return ( 0 === strpos( $phone, '+' ) ? '+' : '' ) . substr( $digits, 0, 20 );
	}

	/**
	 * Builds the WHERE clause shared by query() and count().
	 *
	 * @param array $filters Optional "search" text and "tag_id".
	 * @return array SQL fragment and its prepare() arguments.
	 */
	private static function where_clause( array $filters ) {
		global $wpdb;

		$conditions = array();
		$args       = array();
		$search     = trim( (string) ( $filters['search'] ?? '' ) );
		$tag_id     = (int) ( $filters['tag_id'] ?? 0 );

		if ( '' !== $search ) {
			$like         = '%' . $wpdb->esc_like( $search ) . '%';
			$conditions[] = '( c.name LIKE %s OR c.email LIKE %s OR c.phone LIKE %s )';
			array_push( $args, $like, $like, $like );
		}

		if ( $tag_id ) {
			$conditions[] = 'c.id IN ( SELECT contact_id FROM ' . LeadLoop_Tags::pivot_table() . ' WHERE tag_id = %d )';
			$args[]       = $tag_id;
		}

		return array(
			'sql'  => $conditions ? 'WHERE ' . implode( ' AND ', $conditions ) : '',
			'args' => $args,
		);
	}

	/**
	 * Loads one contact by a column value.
	 *
	 * @param string     $column      Column name: id, email or phone.
	 * @param int|string $value       Value to match.
	 * @param string     $placeholder Placeholder for prepare().
	 * @return array|null
	 */
	private static function find_by( $column, $value, $placeholder ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL -- Table and column names are internal constants.
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE {$column} = {$placeholder} ORDER BY id ASC LIMIT 1", $value ), ARRAY_A );

		return $row ? self::hydrate( $row ) : null;
	}

	/**
	 * Sanitizes contact details.
	 *
	 * @param array $details Raw name, email and phone.
	 * @return array
	 */
	private static function clean_details( array $details ) {
		return array(
			'name'  => mb_substr( sanitize_text_field( (string) ( $details['name'] ?? '' ) ), 0, 190 ),
			'email' => self::normalize_email( $details['email'] ?? '' ),
			'phone' => self::normalize_phone( $details['phone'] ?? '' ),
		);
	}

	/**
	 * Converts a database row into a typed contact array.
	 *
	 * @param array $row Database row.
	 * @return array
	 */
	private static function hydrate( array $row ) {
		$row['id'] = (int) $row['id'];

		return $row;
	}
}
