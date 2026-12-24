<?php
/**
 * Stores workflow runs: one row per contact going through a workflow.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Workflow run repository.
 */
class LeadLoop_Workflow_Runs {

	const STATUS_WAITING = 'waiting';
	const STATUS_RUNNING = 'running';
	const STATUS_DONE    = 'done';
	const STATUS_STOPPED = 'stopped';
	const STATUS_FAILED  = 'failed';
	const MAX_LOG_LINES  = 100;

	/**
	 * Returns the runs table name.
	 *
	 * @return string
	 */
	public static function table_name() {
		global $wpdb;

		return $wpdb->prefix . 'leadloop_workflow_runs';
	}

	/**
	 * Status slugs and their labels.
	 *
	 * @return array
	 */
	public static function statuses() {
		return array(
			self::STATUS_WAITING => __( 'Waiting', 'leadloop' ),
			self::STATUS_RUNNING => __( 'Running', 'leadloop' ),
			self::STATUS_DONE    => __( 'Finished', 'leadloop' ),
			self::STATUS_STOPPED => __( 'Stopped', 'leadloop' ),
			self::STATUS_FAILED  => __( 'Failed', 'leadloop' ),
		);
	}

	/**
	 * Starts a run that is due immediately.
	 *
	 * @param int $workflow_id   Workflow ID.
	 * @param int $contact_id    Contact ID.
	 * @param int $submission_id Submission that started the run, or 0.
	 * @param int $depth         How many runs led to this one; 0 for a run not started by another run.
	 * @return int Run ID, or 0 on failure.
	 */
	public static function create( $workflow_id, $contact_id, $submission_id, $depth = 0 ) {
		global $wpdb;

		$now = current_time( 'mysql', true );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$inserted = $wpdb->insert(
			self::table_name(),
			array(
				'workflow_id'   => (int) $workflow_id,
				'contact_id'    => (int) $contact_id,
				'submission_id' => (int) $submission_id,
				'step_index'    => 0,
				'depth'         => (int) $depth,
				'status'        => self::STATUS_WAITING,
				'run_at'        => $now,
				'log'           => '[]',
				'created_at'    => $now,
				'updated_at'    => $now,
			),
			array( '%d', '%d', '%d', '%d', '%d', '%s', '%s', '%s', '%s', '%s' )
		);

		return $inserted ? (int) $wpdb->insert_id : 0;
	}

	/**
	 * Loads one run.
	 *
	 * @param int $run_id Run ID.
	 * @return array|null
	 */
	public static function get( $run_id ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", $run_id ), ARRAY_A );

		return $row ? self::hydrate( $row ) : null;
	}

	/**
	 * Claims a waiting run so only one process works on it.
	 *
	 * @param int $run_id Run ID.
	 * @return bool True when this process now owns the run.
	 */
	public static function claim( $run_id ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		return 1 === $wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = %s, updated_at = %s WHERE id = %d AND status = %s", self::STATUS_RUNNING, current_time( 'mysql', true ), $run_id, self::STATUS_WAITING ) );
	}

	/**
	 * Saves the progress of a run.
	 *
	 * @param array $run Run with its new status, step index, run time and log.
	 */
	public static function save( array $run ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->update(
			self::table_name(),
			array(
				'step_index' => (int) $run['step_index'],
				'next_step'  => $run['next_step'],
				'status'     => $run['status'],
				'run_at'     => $run['run_at'],
				'log'        => wp_json_encode( array_slice( $run['log'], -self::MAX_LOG_LINES ) ),
				'updated_at' => current_time( 'mysql', true ),
			),
			array( 'id' => (int) $run['id'] ),
			array( '%d', '%s', '%s', '%s', '%s', '%s' ),
			array( '%d' )
		);
	}

	/**
	 * Returns the IDs of waiting runs whose time has come.
	 *
	 * @param int $limit Maximum number of runs.
	 * @return int[]
	 */
	public static function due_ids( $limit ) {
		global $wpdb;

		$table = self::table_name();

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$table} WHERE status = %s AND run_at <= %s ORDER BY run_at ASC, id ASC LIMIT %d", self::STATUS_WAITING, current_time( 'mysql', true ), $limit ) );

		return array_map( 'intval', $ids );
	}

	/**
	 * Marks runs that have been "running" for too long as failed.
	 *
	 * A run only stays in that state when the process working on it died.
	 *
	 * @param int   $older_than_seconds Age after which a running run counts as stuck.
	 * @param array $log_line           History line (time and message) that explains the failure.
	 */
	public static function fail_stuck( $older_than_seconds, array $log_line ) {
		global $wpdb;

		$table  = self::table_name();
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - (int) $older_than_seconds );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE status = %s AND updated_at < %s", self::STATUS_RUNNING, $cutoff ), ARRAY_A );

		foreach ( $rows ? $rows : array() as $row ) {
			$run           = self::hydrate( $row );
			$run['status'] = self::STATUS_FAILED;
			$run['log'][]  = $log_line;

			self::save( $run );
		}
	}

	/**
	 * Lists runs, newest first.
	 *
	 * @param int $workflow_id Workflow ID, or 0 for all workflows.
	 * @param int $per_page    Rows per page.
	 * @param int $page        Page number, starting at 1.
	 * @return array
	 */
	public static function query( $workflow_id = 0, $per_page = 20, $page = 1 ) {
		global $wpdb;

		$table  = self::table_name();
		$offset = max( 0, ( (int) $page - 1 ) * (int) $per_page );

		if ( $workflow_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE workflow_id = %d ORDER BY id DESC LIMIT %d OFFSET %d", $workflow_id, $per_page, $offset ), ARRAY_A );
		} else {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} ORDER BY id DESC LIMIT %d OFFSET %d", $per_page, $offset ), ARRAY_A );
		}

		return array_map( array( __CLASS__, 'hydrate' ), $rows ? $rows : array() );
	}

	/**
	 * Counts runs.
	 *
	 * @param int $workflow_id Workflow ID, or 0 for all workflows.
	 * @return int
	 */
	public static function count( $workflow_id = 0 ) {
		return array_sum( self::counts_by_status( $workflow_id ) );
	}

	/**
	 * Counts runs per status.
	 *
	 * @param int $workflow_id Workflow ID, or 0 for all workflows.
	 * @return array Count per status slug; every status is present.
	 */
	public static function counts_by_status( $workflow_id = 0 ) {
		global $wpdb;

		$table  = self::table_name();
		$counts = array_fill_keys( array_keys( self::statuses() ), 0 );

		if ( $workflow_id ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT status, COUNT(*) AS total FROM {$table} WHERE workflow_id = %d GROUP BY status", $workflow_id ), ARRAY_A );
		} else {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$rows = $wpdb->get_results( "SELECT status, COUNT(*) AS total FROM {$table} GROUP BY status", ARRAY_A );
		}

		foreach ( $rows ? $rows : array() as $row ) {
			if ( isset( $counts[ $row['status'] ] ) ) {
				$counts[ $row['status'] ] = (int) $row['total'];
			}
		}

		return $counts;
	}

	/**
	 * Lists the runs of a contact, newest first.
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
	 * Deletes the run history of a workflow.
	 *
	 * @param int $workflow_id Workflow ID.
	 */
	public static function delete_by_workflow( $workflow_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->delete( self::table_name(), array( 'workflow_id' => (int) $workflow_id ), array( '%d' ) );
	}

	/**
	 * Deletes the runs of a contact that is being deleted.
	 *
	 * @param int $contact_id Contact ID.
	 */
	public static function delete_by_contact( $contact_id ) {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->delete( self::table_name(), array( 'contact_id' => (int) $contact_id ), array( '%d' ) );
	}

	/**
	 * Converts a database row into a typed run array.
	 *
	 * @param array $row Database row.
	 * @return array Log entries are arrays with "time" (GMT MySQL datetime) and "message".
	 */
	private static function hydrate( array $row ) {
		$log = json_decode( $row['log'], true );

		return array(
			'id'            => (int) $row['id'],
			'workflow_id'   => (int) $row['workflow_id'],
			'contact_id'    => (int) $row['contact_id'],
			'submission_id' => (int) $row['submission_id'],
			'step_index'    => (int) $row['step_index'],
			'next_step'     => (string) ( $row['next_step'] ?? '' ),
			'depth'         => (int) ( $row['depth'] ?? 0 ),
			'status'        => $row['status'],
			'run_at'        => $row['run_at'],
			'log'           => is_array( $log ) ? $log : array(),
			'created_at'    => $row['created_at'],
			'updated_at'    => $row['updated_at'],
		);
	}
}
