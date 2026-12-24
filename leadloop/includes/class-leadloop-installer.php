<?php
/**
 * Creates and upgrades the database schema.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Handles activation and schema upgrades.
 */
class LeadLoop_Installer {

	const DB_VERSION        = '5';
	const DB_VERSION_OPTION = 'leadloop_db_version';

	/**
	 * Runs on plugin activation.
	 */
	public static function activate() {
		self::create_tables();
	}

	/**
	 * Creates the tables when the stored schema version is out of date.
	 */
	public static function maybe_upgrade() {
		if ( get_option( self::DB_VERSION_OPTION ) !== self::DB_VERSION ) {
			self::create_tables();
		}
	}

	/**
	 * Creates or updates the plugin's tables.
	 */
	private static function create_tables() {
		global $wpdb;

		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		$submissions     = LeadLoop_Submissions::table_name();
		$contacts        = LeadLoop_Contacts::table_name();
		$tags            = LeadLoop_Tags::table_name();
		$contact_tags    = LeadLoop_Tags::pivot_table();
		$workflow_runs   = LeadLoop_Workflow_Runs::table_name();
		$charset_collate = $wpdb->get_charset_collate();

		dbDelta(
			"CREATE TABLE {$submissions} (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				form_id bigint(20) unsigned NOT NULL,
				contact_id bigint(20) unsigned NOT NULL DEFAULT 0,
				entry longtext NOT NULL,
				page_url varchar(2083) NOT NULL DEFAULT '',
				created_at datetime NOT NULL,
				PRIMARY KEY  (id),
				KEY form_id (form_id),
				KEY contact_id (contact_id),
				KEY created_at (created_at)
			) {$charset_collate};"
		);

		dbDelta(
			"CREATE TABLE {$contacts} (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				name varchar(190) NOT NULL DEFAULT '',
				email varchar(190) NOT NULL DEFAULT '',
				phone varchar(40) NOT NULL DEFAULT '',
				created_at datetime NOT NULL,
				updated_at datetime NOT NULL,
				PRIMARY KEY  (id),
				KEY email (email),
				KEY phone (phone)
			) {$charset_collate};"
		);

		dbDelta(
			"CREATE TABLE {$tags} (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				name varchar(100) NOT NULL,
				slug varchar(100) NOT NULL,
				PRIMARY KEY  (id),
				UNIQUE KEY slug (slug)
			) {$charset_collate};"
		);

		dbDelta(
			"CREATE TABLE {$contact_tags} (
				contact_id bigint(20) unsigned NOT NULL,
				tag_id bigint(20) unsigned NOT NULL,
				created_at datetime NOT NULL,
				PRIMARY KEY  (contact_id,tag_id),
				KEY tag_id (tag_id)
			) {$charset_collate};"
		);

		dbDelta(
			"CREATE TABLE {$workflow_runs} (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				workflow_id bigint(20) unsigned NOT NULL,
				contact_id bigint(20) unsigned NOT NULL,
				submission_id bigint(20) unsigned NOT NULL DEFAULT 0,
				step_index int(10) unsigned NOT NULL DEFAULT 0,
				next_step varchar(64) NOT NULL DEFAULT '',
				depth smallint(5) unsigned NOT NULL DEFAULT 0,
				status varchar(20) NOT NULL,
				run_at datetime NOT NULL,
				log longtext NOT NULL,
				created_at datetime NOT NULL,
				updated_at datetime NOT NULL,
				PRIMARY KEY  (id),
				KEY workflow_id (workflow_id),
				KEY contact_id (contact_id),
				KEY due (status,run_at)
			) {$charset_collate};"
		);

		// Autoloaded, because the version is checked on every request.
		update_option( self::DB_VERSION_OPTION, self::DB_VERSION, true );
	}
}
