<?php
/**
 * Admin screens for workflows: list, editor shell and activity.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Workflows list, workflow editor shell, run history and their actions.
 */
class LeadLoop_Workflows_Admin {

	const PAGE_WORKFLOWS = 'leadloop-workflows';
	const RUNS_PER_PAGE  = 20;
	const NEW_WORKFLOW   = 'new';

	/**
	 * Hooks the actions of the workflows screens.
	 */
	public static function register() {
		add_action( 'admin_post_leadloop_toggle_workflow', array( __CLASS__, 'handle_toggle_workflow' ) );
		add_action( 'admin_post_leadloop_delete_workflow', array( __CLASS__, 'handle_delete_workflow' ) );
	}

	/**
	 * Adds the Workflows page to the plugin menu.
	 *
	 * @param string $parent_slug Slug of the plugin's top-level menu.
	 * @param string $capability  Capability required to open the page.
	 * @return array Hook suffix of the page, keyed by page slug.
	 */
	public static function register_menu( $parent_slug, $capability ) {
		return array(
			self::PAGE_WORKFLOWS => add_submenu_page(
				$parent_slug,
				__( 'Workflows', 'leadloop' ),
				__( 'Workflows', 'leadloop' ),
				$capability,
				self::PAGE_WORKFLOWS,
				array( __CLASS__, 'render_page' )
			),
		);
	}

	/**
	 * URL of the workflows list.
	 *
	 * @return string
	 */
	public static function workflows_url() {
		return admin_url( 'admin.php?page=' . self::PAGE_WORKFLOWS );
	}

	/**
	 * URL of the editor for a workflow.
	 *
	 * @param int $workflow_id Workflow ID, or 0 for a new workflow.
	 * @return string
	 */
	public static function editor_url( $workflow_id = 0 ) {
		return add_query_arg( 'workflow', $workflow_id ? (int) $workflow_id : self::NEW_WORKFLOW, self::workflows_url() );
	}

	/**
	 * URL of the run history of a workflow.
	 *
	 * @param int $workflow_id Workflow ID.
	 * @return string
	 */
	public static function activity_url( $workflow_id ) {
		return add_query_arg( 'activity', (int) $workflow_id, self::workflows_url() );
	}

	/**
	 * Tells whether the current request opens the workflow editor.
	 *
	 * @return bool
	 */
	public static function is_editor_view() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only view parameter.
		return isset( $_GET['workflow'] );
	}

	/**
	 * Returns the workflow the editor should open.
	 *
	 * @return array|null A blank workflow for "new", null when the requested workflow is missing.
	 */
	private static function requested_workflow() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only view parameter.
		$requested = isset( $_GET['workflow'] ) ? sanitize_key( wp_unslash( $_GET['workflow'] ) ) : '';

		if ( self::NEW_WORKFLOW === $requested ) {
			return LeadLoop_Workflows::default_workflow();
		}

		return LeadLoop_Workflows::get( absint( $requested ) );
	}

	/**
	 * Loads the editor script, its styles and the data it starts from.
	 */
	public static function enqueue_editor_assets() {
		$workflow = self::requested_workflow();

		if ( ! $workflow ) {
			return;
		}

		LeadLoop_Admin::register_sortable();

		wp_enqueue_style( 'leadloop-workflow-editor', LEADLOOP_URL . 'assets/css/workflow-editor.css', array(), LEADLOOP_VERSION );
		wp_enqueue_script( 'leadloop-workflow-editor', LEADLOOP_URL . 'assets/js/workflow-editor.js', array( 'leadloop-sortable', 'wp-i18n' ), LEADLOOP_VERSION, true );
		wp_set_script_translations( 'leadloop-workflow-editor', 'leadloop' );

		$data = array(
			'workflow'     => $workflow,
			'triggerTypes' => LeadLoop_Workflows::trigger_types(),
			'stepTypes'    => LeadLoop_Workflows::step_types(),
			'waitUnits'    => array_keys( LeadLoop_Workflows::WAIT_UNITS ),
			'forms'        => self::editor_forms(),
			'tags'         => array_values( wp_list_pluck( LeadLoop_Tags::all(), 'name' ) ),
			'restUrl'      => esc_url_raw( rest_url( 'leadloop/v1/' ) ),
			'nonce'        => wp_create_nonce( 'wp_rest' ),
			'listUrl'      => self::workflows_url(),
			'editorUrl'    => self::workflows_url(),
			'adminEmail'   => get_option( 'admin_email' ),
		);

		wp_add_inline_script( 'leadloop-workflow-editor', 'window.leadloopWorkflow = ' . wp_json_encode( $data ) . ';', 'before' );
	}

	/**
	 * Returns every form with the fields the editor can refer to.
	 *
	 * @return array Forms: id, title and fields (id, label, type).
	 */
	private static function editor_forms() {
		$forms = array();

		foreach ( LeadLoop_Forms::all() as $form_post ) {
			$form = LeadLoop_Forms::get( $form_post->ID );

			if ( ! $form ) {
				continue;
			}

			$fields = array();

			foreach ( $form['fields'] as $field ) {
				$fields[] = array(
					'id'    => (string) ( $field['id'] ?? '' ),
					'label' => (string) ( $field['label'] ?? '' ),
					'type'  => (string) ( $field['type'] ?? '' ),
				);
			}

			$forms[] = array(
				'id'     => $form['id'],
				'title'  => $form['title'],
				'fields' => $fields,
			);
		}

		return $forms;
	}

	/**
	 * Switches a workflow on or off from the list.
	 */
	public static function handle_toggle_workflow() {
		LeadLoop_Admin::require_capability();

		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- The nonce checked below includes this ID.
		$workflow_id = isset( $_POST['workflow'] ) ? absint( wp_unslash( $_POST['workflow'] ) ) : 0;

		check_admin_referer( 'leadloop_toggle_workflow_' . $workflow_id );

		if ( ! LeadLoop_Workflows::get( $workflow_id ) ) {
			LeadLoop_Admin::redirect_with_notice( self::workflows_url(), 'workflow_missing' );
		}

		$enable = isset( $_POST['enable'] ) && '1' === sanitize_key( wp_unslash( $_POST['enable'] ) );

		LeadLoop_Workflows::set_enabled( $workflow_id, $enable );
		LeadLoop_Admin::redirect_with_notice( self::workflows_url(), $enable ? 'workflow_enabled' : 'workflow_disabled' );
	}

	/**
	 * Deletes a workflow and its run history.
	 */
	public static function handle_delete_workflow() {
		LeadLoop_Admin::require_capability();

		$workflow_id = LeadLoop_Admin::query_id( 'workflow' );

		check_admin_referer( 'leadloop_delete_workflow_' . $workflow_id );

		LeadLoop_Admin::redirect_with_notice( self::workflows_url(), LeadLoop_Workflows::delete( $workflow_id ) ? 'workflow_deleted' : 'workflow_missing' );
	}

	/**
	 * Renders the view the request asks for: editor, activity or list.
	 */
	public static function render_page() {
		if ( self::is_editor_view() ) {
			self::render_editor();
			return;
		}

		$activity_id = LeadLoop_Admin::query_id( 'activity' );

		echo '<div class="wrap leadloop-admin">';

		if ( $activity_id ) {
			self::render_activity( $activity_id );
		} else {
			self::render_list();
		}

		echo '</div>';
	}

	/**
	 * Renders the editor shell. The editor script draws the interface inside it.
	 */
	private static function render_editor() {
		if ( ! self::requested_workflow() ) {
			printf(
				'<div class="wrap"><div class="notice notice-error"><p>%s <a href="%s">%s</a></p></div></div>',
				esc_html__( 'This workflow does not exist.', 'leadloop' ),
				esc_url( self::workflows_url() ),
				esc_html__( 'Back to all workflows', 'leadloop' )
			);
			return;
		}

		// The heading and header-end marker keep notices from other plugins above the editor instead of inside it.
		printf(
			'<div class="wrap leadloop-workflow-wrap"><h1 class="screen-reader-text">%s</h1><hr class="wp-header-end"><div id="leadloop-workflow"></div></div>',
			esc_html__( 'Workflow Editor', 'leadloop' )
		);
	}

	/**
	 * Prints the workflows list.
	 */
	private static function render_list() {
		$workflows = LeadLoop_Workflows::all();

		LeadLoop_Admin::render_header(
			__( 'Workflows', 'leadloop' ),
			__( 'Automatic follow-ups that run by themselves when something happens.', 'leadloop' ),
			__( "A workflow does things for you automatically. You choose what starts it and the steps that follow. For example: when the tag 'new lead' is added → send a welcome email → wait 2 days → send a follow-up.", 'leadloop' ),
			self::editor_url(),
			__( 'Add New Workflow', 'leadloop' )
		);

		if ( ! $workflows ) {
			LeadLoop_Admin::render_empty_state(
				__( 'No workflows yet', 'leadloop' ),
				__( 'Choose what starts the workflow, then add the steps that should follow: emails, tags, waits and conditions.', 'leadloop' ),
				self::editor_url(),
				__( 'Create your first workflow', 'leadloop' )
			);
			return;
		}
		?>
		<div class="leadloop-card leadloop-card--flush">
			<table class="leadloop-table leadloop-workflows">
				<thead>
					<tr>
						<th scope="col"><?php esc_html_e( 'Name', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Trigger', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Steps', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Status', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Runs', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Actions', 'leadloop' ); ?></th>
					</tr>
				</thead>
				<tbody>
					<?php
					foreach ( $workflows as $workflow ) {
						self::render_workflow_row( $workflow );
					}
					?>
				</tbody>
			</table>
		</div>
		<?php
	}

	/**
	 * Prints one row of the workflows list.
	 *
	 * @param array $workflow Workflow data.
	 */
	private static function render_workflow_row( array $workflow ) {
		$workflow_id  = $workflow['id'];
		$editor_url   = self::editor_url( $workflow_id );
		$activity_url = self::activity_url( $workflow_id );
		$summary      = self::runs_summary( LeadLoop_Workflow_Runs::counts_by_status( $workflow_id ) );
		?>
		<tr class="leadloop-workflow-row" data-workflow-id="<?php echo esc_attr( $workflow_id ); ?>">
			<td data-label="<?php esc_attr_e( 'Name', 'leadloop' ); ?>">
				<a class="leadloop-table__title" href="<?php echo esc_url( $editor_url ); ?>"><?php echo esc_html( $workflow['title'] ); ?></a>
			</td>
			<td data-label="<?php esc_attr_e( 'Trigger', 'leadloop' ); ?>"><?php echo esc_html( LeadLoop_Workflows::describe_trigger( $workflow ) ); ?></td>
			<td data-label="<?php esc_attr_e( 'Steps', 'leadloop' ); ?>"><?php echo esc_html( number_format_i18n( count( $workflow['steps'] ) ) ); ?></td>
			<td data-label="<?php esc_attr_e( 'Status', 'leadloop' ); ?>">
				<?php self::render_switch( $workflow ); ?>
			</td>
			<td data-label="<?php esc_attr_e( 'Runs', 'leadloop' ); ?>">
				<?php if ( '' !== $summary ) : ?>
					<a class="leadloop-runs-summary" href="<?php echo esc_url( $activity_url ); ?>"><?php echo esc_html( $summary ); ?></a>
				<?php else : ?>
					<span class="leadloop-muted"><?php esc_html_e( 'No runs yet', 'leadloop' ); ?></span>
				<?php endif; ?>
			</td>
			<td data-label="<?php esc_attr_e( 'Actions', 'leadloop' ); ?>">
				<div class="leadloop-actions">
					<a href="<?php echo esc_url( $editor_url ); ?>"><?php esc_html_e( 'Edit', 'leadloop' ); ?></a>
					<a href="<?php echo esc_url( $activity_url ); ?>"><?php esc_html_e( 'Activity', 'leadloop' ); ?></a>
					<a class="leadloop-danger" href="<?php echo esc_url( LeadLoop_Admin::delete_url( 'leadloop_delete_workflow', 'workflow', $workflow_id ) ); ?>" data-leadloop-confirm="<?php esc_attr_e( 'Delete this workflow and its history?', 'leadloop' ); ?>"><?php esc_html_e( 'Delete', 'leadloop' ); ?></a>
				</div>
			</td>
		</tr>
		<?php
	}

	/**
	 * Prints the On/Off switch of a workflow.
	 *
	 * @param array $workflow Workflow data.
	 */
	private static function render_switch( array $workflow ) {
		$is_on = $workflow['enabled'];
		$label = $is_on
			/* translators: %s: workflow name. */
			? sprintf( __( 'Switch off the workflow "%s"', 'leadloop' ), $workflow['title'] )
			/* translators: %s: workflow name. */
			: sprintf( __( 'Switch on the workflow "%s"', 'leadloop' ), $workflow['title'] );
		?>
		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" class="leadloop-switch-form">
			<input type="hidden" name="action" value="leadloop_toggle_workflow">
			<input type="hidden" name="workflow" value="<?php echo esc_attr( $workflow['id'] ); ?>">
			<input type="hidden" name="enable" value="<?php echo $is_on ? '0' : '1'; ?>">
			<?php wp_nonce_field( 'leadloop_toggle_workflow_' . $workflow['id'] ); ?>
			<button type="submit" class="leadloop-switch<?php echo $is_on ? ' is-on' : ''; ?>" role="switch" aria-checked="<?php echo $is_on ? 'true' : 'false'; ?>" aria-label="<?php echo esc_attr( $label ); ?>">
				<span class="leadloop-switch__track" aria-hidden="true"><span class="leadloop-switch__thumb"></span></span>
				<span class="leadloop-switch__label"><?php echo esc_html( $is_on ? __( 'On', 'leadloop' ) : __( 'Off', 'leadloop' ) ); ?></span>
			</button>
		</form>
		<?php
	}

	/**
	 * Describes run counts in one line, e.g. "3 waiting · 12 finished".
	 *
	 * @param array $counts Count per status slug.
	 * @return string Empty when there are no runs.
	 */
	private static function runs_summary( array $counts ) {
		$formats = array(
			/* translators: %s: number of runs. */
			LeadLoop_Workflow_Runs::STATUS_WAITING => __( '%s waiting', 'leadloop' ),
			/* translators: %s: number of runs. */
			LeadLoop_Workflow_Runs::STATUS_RUNNING => __( '%s running', 'leadloop' ),
			/* translators: %s: number of runs. */
			LeadLoop_Workflow_Runs::STATUS_DONE    => __( '%s finished', 'leadloop' ),
			/* translators: %s: number of runs. */
			LeadLoop_Workflow_Runs::STATUS_STOPPED => __( '%s stopped', 'leadloop' ),
			/* translators: %s: number of runs. */
			LeadLoop_Workflow_Runs::STATUS_FAILED  => __( '%s failed', 'leadloop' ),
		);
		$parts   = array();

		foreach ( $formats as $status => $format ) {
			if ( ! empty( $counts[ $status ] ) ) {
				$parts[] = sprintf( $format, number_format_i18n( $counts[ $status ] ) );
			}
		}

		return implode( ' · ', $parts );
	}

	/**
	 * Prints the run history of one workflow.
	 *
	 * @param int $workflow_id Workflow ID.
	 */
	private static function render_activity( $workflow_id ) {
		$workflow = LeadLoop_Workflows::get( $workflow_id );

		LeadLoop_Admin::render_header(
			/* translators: %s: workflow name. */
			$workflow ? sprintf( __( 'Activity: %s', 'leadloop' ), $workflow['title'] ) : __( 'Workflow activity', 'leadloop' ),
			__( 'Everyone who has entered this workflow, newest first.', 'leadloop' ),
			__( 'Each row is one contact going through the workflow. "Waiting" means a wait step is counting down, "Finished" means every step ran, and "Stopped" means a condition was not met or the workflow was switched off. Open History to see what happened at each step.', 'leadloop' ),
			$workflow ? self::editor_url( $workflow_id ) : '',
			__( 'Edit workflow', 'leadloop' )
		);

		if ( ! $workflow ) {
			LeadLoop_Admin::render_empty_state(
				__( 'Workflow not found', 'leadloop' ),
				__( 'It may have been deleted.', 'leadloop' ),
				self::workflows_url(),
				__( 'Back to workflows', 'leadloop' )
			);
			return;
		}

		$counts = LeadLoop_Workflow_Runs::counts_by_status( $workflow_id );
		$total  = array_sum( $counts );
		?>
		<p class="leadloop-back">
			<a class="button" href="<?php echo esc_url( self::workflows_url() ); ?>">&larr; <?php esc_html_e( 'Back to workflows', 'leadloop' ); ?></a>
		</p>

		<ul class="leadloop-stats">
			<?php foreach ( LeadLoop_Workflow_Runs::statuses() as $status => $label ) : ?>
				<li class="leadloop-stat leadloop-stat--<?php echo esc_attr( $status ); ?>">
					<span class="leadloop-stat__value"><?php echo esc_html( number_format_i18n( $counts[ $status ] ) ); ?></span>
					<span class="leadloop-stat__label"><?php echo esc_html( $label ); ?></span>
				</li>
			<?php endforeach; ?>
		</ul>
		<?php
		if ( ! $total ) {
			LeadLoop_Admin::render_empty_state(
				__( 'No one has entered this workflow yet.', 'leadloop' ),
				$workflow['enabled']
					? __( 'People appear here as soon as the trigger happens for them.', 'leadloop' )
					: __( 'This workflow is switched off. Switch it on so it can start when the trigger happens.', 'leadloop' )
			);
			return;
		}

		$total_pages = (int) ceil( $total / self::RUNS_PER_PAGE );
		$page        = min( max( 1, LeadLoop_Admin::query_id( 'paged' ) ), $total_pages );
		$step_count  = count( $workflow['steps'] );
		$statuses    = LeadLoop_Workflow_Runs::statuses();
		?>
		<div class="leadloop-card leadloop-card--flush">
			<table class="leadloop-table leadloop-runs">
				<thead>
					<tr>
						<th scope="col"><?php esc_html_e( 'Contact', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Status', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Progress', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Next action', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'Started', 'leadloop' ); ?></th>
						<th scope="col"><?php esc_html_e( 'History', 'leadloop' ); ?></th>
					</tr>
				</thead>
				<tbody>
					<?php
					foreach ( LeadLoop_Workflow_Runs::query( $workflow_id, self::RUNS_PER_PAGE, $page ) as $run ) {
						self::render_run_row( $run, $step_count, $statuses );
					}
					?>
				</tbody>
			</table>
		</div>
		<?php
		self::render_pagination( self::activity_url( $workflow_id ), $page, $total_pages );
	}

	/**
	 * Prints one row of the run history.
	 *
	 * @param array $run        Run data.
	 * @param int   $step_count Number of steps in the workflow.
	 * @param array $statuses   Status labels keyed by slug.
	 */
	private static function render_run_row( array $run, $step_count, array $statuses ) {
		$contact    = LeadLoop_Contacts::get( $run['contact_id'] );
		$is_waiting = LeadLoop_Workflow_Runs::STATUS_WAITING === $run['status'];
		?>
		<tr class="leadloop-run-row" data-run-id="<?php echo esc_attr( $run['id'] ); ?>">
			<td data-label="<?php esc_attr_e( 'Contact', 'leadloop' ); ?>">
				<?php if ( $contact ) : ?>
					<a class="leadloop-table__title" href="<?php echo esc_url( LeadLoop_Contacts_Admin::contact_url( $contact['id'] ) ); ?>"><?php echo esc_html( LeadLoop_Contacts_Admin::contact_label( $contact ) ); ?></a>
				<?php else : ?>
					<span class="leadloop-muted"><?php esc_html_e( '(deleted contact)', 'leadloop' ); ?></span>
				<?php endif; ?>
			</td>
			<td data-label="<?php esc_attr_e( 'Status', 'leadloop' ); ?>">
				<?php self::render_status_pill( $run['status'], $statuses ); ?>
			</td>
			<td data-label="<?php esc_attr_e( 'Progress', 'leadloop' ); ?>"><?php echo esc_html( self::run_progress( $run, $step_count ) ); ?></td>
			<td data-label="<?php esc_attr_e( 'Next action', 'leadloop' ); ?>">
				<?php echo $is_waiting ? esc_html( LeadLoop_Admin::format_date( $run['run_at'] ) ) : '<span class="leadloop-muted">&mdash;</span>'; ?>
			</td>
			<td data-label="<?php esc_attr_e( 'Started', 'leadloop' ); ?>"><?php echo esc_html( LeadLoop_Admin::format_date( $run['created_at'] ) ); ?></td>
			<td data-label="<?php esc_attr_e( 'History', 'leadloop' ); ?>">
				<?php self::render_run_log( $run['log'] ); ?>
			</td>
		</tr>
		<?php
	}

	/**
	 * Prints the status of a run as a coloured pill.
	 *
	 * @param string $status   Status slug.
	 * @param array  $statuses Status labels keyed by slug.
	 */
	public static function render_status_pill( $status, array $statuses ) {
		printf(
			'<span class="leadloop-pill leadloop-pill--%s">%s</span>',
			esc_attr( $status ),
			esc_html( $statuses[ $status ] ?? $status )
		);
	}

	/**
	 * Describes where a run is in its workflow.
	 *
	 * @param array $run        Run data.
	 * @param int   $step_count Number of steps in the workflow.
	 * @return string "Step 2 of 5", or a dash for finished runs.
	 */
	private static function run_progress( array $run, $step_count ) {
		if ( ! $step_count || LeadLoop_Workflow_Runs::STATUS_DONE === $run['status'] ) {
			return '—';
		}

		// A waiting run already points at the step that follows its wait step.
		$current = LeadLoop_Workflow_Runs::STATUS_WAITING === $run['status'] ? $run['step_index'] : $run['step_index'] + 1;

		/* translators: 1: current step number, 2: total number of steps. */
		return sprintf( __( 'Step %1$s of %2$s', 'leadloop' ), number_format_i18n( min( max( 1, $current ), $step_count ) ), number_format_i18n( $step_count ) );
	}

	/**
	 * Prints the collapsible history of a run.
	 *
	 * @param array $log Log entries: time (GMT) and message.
	 */
	private static function render_run_log( array $log ) {
		if ( ! $log ) {
			echo '<span class="leadloop-muted">&mdash;</span>';
			return;
		}
		?>
		<details class="leadloop-history">
			<summary>
				<?php
				/* translators: %s: number of history lines. */
				echo esc_html( sprintf( _n( 'History (%s line)', 'History (%s lines)', count( $log ), 'leadloop' ), number_format_i18n( count( $log ) ) ) );
				?>
			</summary>
			<?php self::render_log_lines( $log ); ?>
		</details>
		<?php
	}

	/**
	 * Prints log lines as a list of time and message.
	 *
	 * @param array $log Log entries: time (GMT) and message.
	 */
	public static function render_log_lines( array $log ) {
		echo '<ul class="leadloop-log">';

		foreach ( $log as $line ) {
			if ( ! is_array( $line ) ) {
				continue;
			}

			$time = (string) ( $line['time'] ?? '' );

			printf(
				'<li><span class="leadloop-log__time">%s</span><span class="leadloop-log__message">%s</span></li>',
				esc_html( '' !== $time ? LeadLoop_Admin::format_date( $time ) : '' ),
				esc_html( (string) ( $line['message'] ?? '' ) )
			);
		}

		echo '</ul>';
	}

	/**
	 * Prints page links below a table.
	 *
	 * @param string $base_url    URL of the first page.
	 * @param int    $page        Current page.
	 * @param int    $total_pages Number of pages.
	 */
	private static function render_pagination( $base_url, $page, $total_pages ) {
		if ( $total_pages < 2 ) {
			return;
		}

		$links = paginate_links(
			array(
				'base'      => add_query_arg( 'paged', '%#%', $base_url ),
				'format'    => '',
				'current'   => $page,
				'total'     => $total_pages,
				'prev_text' => __( '&larr; Previous', 'leadloop' ),
				'next_text' => __( 'Next &rarr;', 'leadloop' ),
			)
		);

		printf(
			'<nav class="leadloop-pagination" aria-label="%s">%s</nav>',
			esc_attr__( 'Activity pages', 'leadloop' ),
			wp_kses_post( $links )
		);
	}
}
