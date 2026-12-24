<?php
/**
 * Removes all plugin data when the plugin is deleted.
 *
 * @package LeadLoop
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

global $wpdb;

$leadloop_post_ids = get_posts(
	array(
		'post_type'      => array( 'leadloop_form', 'leadloop_workflow' ),
		'post_status'    => 'any',
		'posts_per_page' => -1,
		'fields'         => 'ids',
	)
);

foreach ( $leadloop_post_ids as $leadloop_post_id ) {
	wp_delete_post( $leadloop_post_id, true );
}

foreach ( array( 'leadloop_submissions', 'leadloop_contacts', 'leadloop_tags', 'leadloop_contact_tags', 'leadloop_workflow_runs' ) as $leadloop_table ) {
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.SchemaChange
	$wpdb->query( "DROP TABLE IF EXISTS {$wpdb->prefix}{$leadloop_table}" );
}

// Rate limit counters.
// phpcs:ignore WordPress.DB.DirectDatabaseQuery
$wpdb->query(
	$wpdb->prepare(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
		$wpdb->esc_like( '_transient_leadloop_rl_' ) . '%',
		$wpdb->esc_like( '_transient_timeout_leadloop_rl_' ) . '%'
	)
);

delete_option( 'leadloop_db_version' );
wp_clear_scheduled_hook( 'leadloop_process_workflow_runs' );
