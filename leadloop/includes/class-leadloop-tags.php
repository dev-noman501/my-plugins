<?php
/**
 * Stores tags and which contacts carry them.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Tag repository.
 */
class LeadLoop_Tags {

	const MAX_NAME_LENGTH = 100;
	const MAX_SLUG_LENGTH = 100;

	/**
	 * Returns the tags table name.
	 *
	 * @return string
	 */
	public static function table_name() {
		global $wpdb;

		return $wpdb->prefix . 'leadloop_tags';
	}

	/**
	 * Returns the table that links contacts to tags.
	 *
	 * @return string
	 */
	public static function pivot_table() {
		global $wpdb;

		return $wpdb->prefix . 'leadloop_contact_tags';
	}

	/**
	 * Lists every tag with the number of contacts that carry it.
	 *
	 * @return array Rows with id, name, slug and contacts.
	 */
	public static function all() {
		global $wpdb;

		$tags  = self::table_name();
		$pivot = self::pivot_table();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- Table names are internal.
		$rows = $wpdb->get_results( "SELECT t.id, t.name, t.slug, COUNT(p.contact_id) AS contacts FROM {$tags} t LEFT JOIN {$pivot} p ON p.tag_id = t.id GROUP BY t.id ORDER BY t.name ASC", ARRAY_A );

		return array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() );
	}

	/**
	 * Loads one tag.
	 *
	 * @param int $tag_id Tag ID.
	 * @return array|null
	 */
	public static function get( $tag_id ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", $tag_id ), ARRAY_A );

		return $row ? self::hydrate( $row ) : null;
	}

	/**
	 * Builds the key a tag name is matched by.
	 *
	 * Names in non-Latin scripts become long once encoded, so a key that
	 * would not fit the column is shortened and ends in a hash of the full key.
	 *
	 * @param string $name Tag name.
	 * @return string Key, or an empty string when the name has no usable characters.
	 */
	public static function slug( $name ) {
		$name = mb_substr( sanitize_text_field( (string) $name ), 0, self::MAX_NAME_LENGTH );
		$slug = sanitize_title( $name );

		if ( strlen( $slug ) > self::MAX_SLUG_LENGTH ) {
			$slug = substr( $slug, 0, self::MAX_SLUG_LENGTH - 33 ) . '-' . md5( $slug );
		}

		return $slug;
	}

	/**
	 * Returns the ID of an existing tag by name.
	 *
	 * Names are matched without regard to case or punctuation.
	 *
	 * @param string $name Tag name.
	 * @return int Tag ID, or 0 when there is no such tag.
	 */
	public static function find_id( $name ) {
		global $wpdb;

		$slug = self::slug( $name );

		if ( '' === $slug ) {
			return 0;
		}

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$table} WHERE slug = %s", $slug ) );
	}

	/**
	 * Returns the ID of a tag, creating the tag when it does not exist yet.
	 *
	 * Names are matched without regard to case or punctuation.
	 *
	 * @param string $name Tag name.
	 * @return int Tag ID, or 0 when the name is empty.
	 */
	public static function get_or_create( $name ) {
		global $wpdb;

		$name   = mb_substr( sanitize_text_field( (string) $name ), 0, self::MAX_NAME_LENGTH );
		$slug   = self::slug( $name );
		$tag_id = self::find_id( $name );

		if ( $tag_id || '' === $slug ) {
			return $tag_id;
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$inserted = $wpdb->insert(
			self::table_name(),
			array(
				'name' => $name,
				'slug' => $slug,
			)
		);

		// A failed insert can mean another request created the same tag a moment ago.
		return $inserted ? (int) $wpdb->insert_id : self::find_id( $name );
	}

	/**
	 * Deletes a tag and removes it from every contact.
	 *
	 * @param int $tag_id Tag ID.
	 * @return bool
	 */
	public static function delete( $tag_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->delete( self::pivot_table(), array( 'tag_id' => (int) $tag_id ), array( '%d' ) );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return (bool) $wpdb->delete( self::table_name(), array( 'id' => (int) $tag_id ), array( '%d' ) );
	}

	/**
	 * Splits a comma separated list into clean, unique tag names.
	 *
	 * @param string $list Comma separated tag names.
	 * @return string[]
	 */
	public static function parse_names( $list ) {
		$names = array();

		foreach ( explode( ',', (string) $list ) as $name ) {
			$name = mb_substr( sanitize_text_field( $name ), 0, self::MAX_NAME_LENGTH );
			$slug = self::slug( $name );

			if ( '' !== $slug && ! isset( $names[ $slug ] ) ) {
				$names[ $slug ] = $name;
			}
		}

		return array_values( $names );
	}

	/**
	 * Adds tags to a contact by name, creating tags that do not exist yet.
	 *
	 * @param int      $contact_id Contact ID.
	 * @param string[] $names      Tag names.
	 */
	public static function add_names_to_contact( $contact_id, array $names ) {
		foreach ( $names as $name ) {
			$tag_id = self::get_or_create( $name );

			if ( $tag_id ) {
				self::add_to_contact( $contact_id, $tag_id );
			}
		}
	}

	/**
	 * Adds a tag to a contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @param int $tag_id     Tag ID.
	 * @return bool True when the tag was newly added, false when the contact already had it.
	 */
	public static function add_to_contact( $contact_id, $tag_id ) {
		global $wpdb;

		$contact_id = (int) $contact_id;
		$tag_id     = (int) $tag_id;
		$pivot      = self::pivot_table();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$added = $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$pivot} ( contact_id, tag_id, created_at ) VALUES ( %d, %d, %s )", $contact_id, $tag_id, current_time( 'mysql', true ) ) );

		if ( ! $added ) {
			return false;
		}

		/**
		 * Fires after a tag is newly added to a contact.
		 *
		 * @param int $contact_id Contact ID.
		 * @param int $tag_id     Tag ID.
		 */
		do_action( 'leadloop_tag_added', $contact_id, $tag_id );

		return true;
	}

	/**
	 * Removes a tag from a contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @param int $tag_id     Tag ID.
	 * @return bool True when the contact had the tag.
	 */
	public static function remove_from_contact( $contact_id, $tag_id ) {
		global $wpdb;

		$contact_id = (int) $contact_id;
		$tag_id     = (int) $tag_id;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$removed = $wpdb->delete(
			self::pivot_table(),
			array(
				'contact_id' => $contact_id,
				'tag_id'     => $tag_id,
			),
			array( '%d', '%d' )
		);

		if ( ! $removed ) {
			return false;
		}

		/**
		 * Fires after a tag is removed from a contact.
		 *
		 * @param int $contact_id Contact ID.
		 * @param int $tag_id     Tag ID.
		 */
		do_action( 'leadloop_tag_removed', $contact_id, $tag_id );

		return true;
	}

	/**
	 * Removes every tag from a contact that is being deleted.
	 *
	 * @param int $contact_id Contact ID.
	 */
	public static function remove_all_from_contact( $contact_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->delete( self::pivot_table(), array( 'contact_id' => (int) $contact_id ), array( '%d' ) );
	}

	/**
	 * Lists the tags of several contacts in one query.
	 *
	 * @param int[] $contact_ids Contact IDs.
	 * @return array Tag rows (id, name, slug, added_at) grouped by contact ID.
	 */
	public static function for_contacts( array $contact_ids ) {
		global $wpdb;

		$contact_ids = array_values( array_filter( array_map( 'absint', $contact_ids ) ) );
		$grouped     = array_fill_keys( $contact_ids, array() );

		if ( ! $contact_ids ) {
			return $grouped;
		}

		$tags         = self::table_name();
		$pivot        = self::pivot_table();
		$placeholders = implode( ',', array_fill( 0, count( $contact_ids ), '%d' ) );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL -- Table names are internal; the placeholder list is generated above.
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT p.contact_id, p.created_at AS added_at, t.id, t.name, t.slug FROM {$pivot} p INNER JOIN {$tags} t ON t.id = p.tag_id WHERE p.contact_id IN ( {$placeholders} ) ORDER BY t.name ASC", $contact_ids ), ARRAY_A );

		foreach ( $rows ? $rows : array() as $row ) {
			$contact_id = (int) $row['contact_id'];

			unset( $row['contact_id'] );

			$grouped[ $contact_id ][] = self::hydrate( $row );
		}

		return $grouped;
	}

	/**
	 * Lists the tags of one contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @return array Tag rows: id, name, slug, added_at.
	 */
	public static function for_contact( $contact_id ) {
		$grouped = self::for_contacts( array( $contact_id ) );

		return $grouped[ (int) $contact_id ] ?? array();
	}

	/**
	 * Converts a database row into a typed tag array.
	 *
	 * @param array $row Database row.
	 * @return array
	 */
	private static function hydrate( array $row ) {
		$row['id'] = (int) $row['id'];

		if ( isset( $row['contacts'] ) ) {
			$row['contacts'] = (int) $row['contacts'];
		}

		return $row;
	}
}
