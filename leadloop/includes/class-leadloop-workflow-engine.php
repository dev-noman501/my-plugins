<?php
/**
 * Runs automation workflows.
 *
 * Triggers start a run for a contact; steps execute top to bottom. A wait
 * step parks the run until a scheduled task picks it up again.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Workflow triggers, step execution and the scheduled runner.
 */
class LeadLoop_Workflow_Engine {

	const CRON_HOOK     = 'leadloop_process_workflow_runs';
	const CRON_SCHEDULE = 'leadloop_every_minute';
	const BATCH_SIZE    = 25;
	const STUCK_AFTER   = 600;

	const WEBHOOK_TIMEOUT = 10;

	/**
	 * Runs started from inside another run beyond this depth are ignored,
	 * which stops workflows that trigger each other in a circle. The depth
	 * is stored with each run, so it also holds across wait steps.
	 */
	const MAX_NESTING = 5;

	/**
	 * Depth given to a run that starts now: 0 outside a run, otherwise one
	 * more than the depth of the run being processed.
	 *
	 * @var int
	 */
	private static $next_depth = 0;

	/**
	 * Hooks the triggers and the scheduled runner.
	 */
	public static function register() {
		add_filter( 'cron_schedules', array( __CLASS__, 'add_schedule' ) ); // phpcs:ignore WordPress.WP.CronInterval.CronSchedulesInterval -- Waits are checked every minute by design.
		add_action( 'init', array( __CLASS__, 'ensure_scheduled' ) );
		add_action( self::CRON_HOOK, array( __CLASS__, 'process_due_runs' ) );

		add_action( 'leadloop_submission_created', array( __CLASS__, 'on_submission' ), 10, 4 );
		add_action( 'leadloop_contact_created', array( __CLASS__, 'on_contact_created' ) );
		add_action( 'leadloop_tag_added', array( __CLASS__, 'on_tag_added' ), 10, 2 );
		add_action( 'leadloop_tag_removed', array( __CLASS__, 'on_tag_removed' ), 10, 2 );
	}

	/**
	 * Adds the one-minute schedule used to resume waiting runs.
	 *
	 * @param array $schedules Registered schedules.
	 * @return array
	 */
	public static function add_schedule( $schedules ) {
		$schedules[ self::CRON_SCHEDULE ] = array(
			'interval' => MINUTE_IN_SECONDS,
			'display'  => __( 'Every minute (LeadLoop workflows)', 'leadloop' ),
		);

		return $schedules;
	}

	/**
	 * Schedules the runner when it is not scheduled yet.
	 */
	public static function ensure_scheduled() {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			wp_schedule_event( time() + MINUTE_IN_SECONDS, self::CRON_SCHEDULE, self::CRON_HOOK );
		}
	}

	/**
	 * Removes the scheduled runner. Called when the plugin is deactivated.
	 */
	public static function unschedule() {
		wp_clear_scheduled_hook( self::CRON_HOOK );
	}

	/**
	 * Trigger: a form was submitted.
	 *
	 * @param int   $submission_id Submission ID.
	 * @param array $form          Form data.
	 * @param array $entry         Clean answers.
	 * @param int   $contact_id    Contact behind the submission, or 0.
	 */
	public static function on_submission( $submission_id, $form, $entry, $contact_id = 0 ) {
		foreach ( LeadLoop_Workflows::enabled_for_trigger( 'form_submitted' ) as $workflow ) {
			if ( ! $workflow['trigger']['form_id'] || (int) $form['id'] === $workflow['trigger']['form_id'] ) {
				self::start( $workflow, $contact_id, $submission_id );
			}
		}
	}

	/**
	 * Trigger: a new contact was created.
	 *
	 * @param int $contact_id Contact ID.
	 */
	public static function on_contact_created( $contact_id ) {
		foreach ( LeadLoop_Workflows::enabled_for_trigger( 'contact_created' ) as $workflow ) {
			self::start( $workflow, $contact_id, 0 );
		}
	}

	/**
	 * Trigger: a tag was added to a contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @param int $tag_id     Tag ID.
	 */
	public static function on_tag_added( $contact_id, $tag_id ) {
		self::start_for_tag( 'tag_added', $contact_id, $tag_id );
	}

	/**
	 * Trigger: a tag was removed from a contact.
	 *
	 * @param int $contact_id Contact ID.
	 * @param int $tag_id     Tag ID.
	 */
	public static function on_tag_removed( $contact_id, $tag_id ) {
		self::start_for_tag( 'tag_removed', $contact_id, $tag_id );
	}

	/**
	 * Resumes every waiting run whose time has come.
	 */
	public static function process_due_runs() {
		LeadLoop_Workflow_Runs::fail_stuck( self::STUCK_AFTER, self::log_line( __( 'Failed: the workflow was interrupted before it could finish.', 'leadloop' ) ) );

		foreach ( LeadLoop_Workflow_Runs::due_ids( self::BATCH_SIZE ) as $run_id ) {
			self::process_run( $run_id );
		}
	}

	/**
	 * Starts the workflows of a tag trigger that match the tag.
	 *
	 * @param string $trigger_type tag_added or tag_removed.
	 * @param int    $contact_id   Contact ID.
	 * @param int    $tag_id       Tag ID.
	 */
	private static function start_for_tag( $trigger_type, $contact_id, $tag_id ) {
		$workflows = LeadLoop_Workflows::enabled_for_trigger( $trigger_type );

		if ( ! $workflows ) {
			return;
		}

		$tag = LeadLoop_Tags::get( $tag_id );

		foreach ( $workflows as $workflow ) {
			$wanted = $workflow['trigger']['tag'];

			if ( '' === $wanted || ( $tag && LeadLoop_Tags::slug( $wanted ) === $tag['slug'] ) ) {
				self::start( $workflow, $contact_id, 0 );
			}
		}
	}

	/**
	 * Starts a run for a contact and executes its first steps right away.
	 *
	 * @param array $workflow      Workflow data.
	 * @param int   $contact_id    Contact ID. Runs need a contact, so 0 is ignored.
	 * @param int   $submission_id Submission that started the run, or 0.
	 */
	private static function start( array $workflow, $contact_id, $submission_id ) {
		if ( ! $contact_id || self::$next_depth >= self::MAX_NESTING ) {
			return;
		}

		$run_id = LeadLoop_Workflow_Runs::create( $workflow['id'], $contact_id, $submission_id, self::$next_depth );

		if ( $run_id ) {
			self::process_run( $run_id );
		}
	}

	/**
	 * Executes a run from its current step until it waits, stops or finishes.
	 *
	 * @param int $run_id Run ID.
	 */
	private static function process_run( $run_id ) {
		if ( ! LeadLoop_Workflow_Runs::claim( $run_id ) ) {
			return;
		}

		$run = LeadLoop_Workflow_Runs::get( $run_id );

		if ( ! $run ) {
			return;
		}

		$workflow = LeadLoop_Workflows::get( $run['workflow_id'] );
		$contact  = LeadLoop_Contacts::get( $run['contact_id'] );

		$outer_depth      = self::$next_depth;
		self::$next_depth = $run['depth'] + 1;

		try {
			$run = self::advance( $run, $workflow, $contact );
		} catch ( Throwable $error ) {
			$run['status'] = LeadLoop_Workflow_Runs::STATUS_FAILED;
			$run['log'][]  = self::log_line( __( 'The workflow failed with an unexpected error.', 'leadloop' ) );
		}

		self::$next_depth = $outer_depth;

		LeadLoop_Workflow_Runs::save( $run );
	}

	/**
	 * Walks a run through its steps.
	 *
	 * @param array      $run      Run data.
	 * @param array|null $workflow Workflow data, or null when it was deleted.
	 * @param array|null $contact  Contact data, or null when it was deleted.
	 * @return array The run with its new status, step index, run time and log.
	 */
	private static function advance( array $run, $workflow, $contact ) {
		$run['status'] = LeadLoop_Workflow_Runs::STATUS_STOPPED;

		if ( ! $workflow || ! $contact ) {
			$run['log'][] = self::log_line( __( 'Stopped: the workflow or the contact no longer exists.', 'leadloop' ) );
			return $run;
		}

		if ( ! $workflow['enabled'] ) {
			$run['log'][] = self::log_line( __( 'Stopped: the workflow is switched off.', 'leadloop' ) );
			return $run;
		}

		$steps      = $workflow['steps'];
		$step_count = count( $steps );
		$submission = $run['submission_id'] ? LeadLoop_Submissions::get( $run['submission_id'] ) : null;

		for ( $index = self::resume_index( $run, $steps ); $index < $step_count; $index++ ) {
			$result               = self::execute_step( $steps[ $index ], $workflow, $contact, $submission );
			$run['log'][]         = self::log_line( $result['message'] );
			$run['step_index']    = $index;

			if ( 'stop' === $result['outcome'] ) {
				return $run;
			}

			if ( 'wait' === $result['outcome'] ) {
				$run['step_index'] = $index + 1;
				$run['next_step']  = isset( $steps[ $index + 1 ] ) ? $steps[ $index + 1 ]['id'] : '';
				$run['status']     = LeadLoop_Workflow_Runs::STATUS_WAITING;
				$run['run_at']     = gmdate( 'Y-m-d H:i:s', time() + $result['delay'] );
				return $run;
			}
		}

		$run['step_index'] = $step_count;
		$run['status']     = LeadLoop_Workflow_Runs::STATUS_DONE;
		$run['log'][]      = self::log_line( __( 'Finished.', 'leadloop' ) );

		return $run;
	}

	/**
	 * Finds the step a run continues with.
	 *
	 * A waiting run remembers the ID of its next step, so adding, deleting or
	 * moving other steps while it waits does not make it skip or repeat one.
	 * When that step no longer exists the stored position is used.
	 *
	 * @param array $run   Run data.
	 * @param array $steps Current steps of the workflow.
	 * @return int Step index.
	 */
	private static function resume_index( array $run, array $steps ) {
		if ( '' !== $run['next_step'] ) {
			foreach ( $steps as $index => $step ) {
				if ( $step['id'] === $run['next_step'] ) {
					return $index;
				}
			}
		}

		return $run['step_index'];
	}

	/**
	 * Executes one step.
	 *
	 * @param array      $step       Step settings.
	 * @param array      $workflow   Workflow data.
	 * @param array      $contact    Contact data.
	 * @param array|null $submission Submission that started the run, if any.
	 * @return array Outcome (continue, wait or stop), a log message and, for waits, the delay in seconds.
	 */
	private static function execute_step( array $step, array $workflow, array $contact, $submission ) {
		$result = array(
			'outcome' => 'continue',
			'message' => '',
			'delay'   => 0,
		);

		switch ( $step['type'] ) {
			case 'send_email':
				$result['message'] = self::send_email( $step, $workflow, $contact, $submission );
				break;

			case 'add_tag':
				LeadLoop_Tags::add_names_to_contact( $contact['id'], LeadLoop_Tags::parse_names( $step['tags'] ) );
				/* translators: %s: tag names. */
				$result['message'] = sprintf( __( 'Added tags: %s', 'leadloop' ), $step['tags'] );
				break;

			case 'remove_tag':
				foreach ( LeadLoop_Tags::parse_names( $step['tags'] ) as $name ) {
					LeadLoop_Tags::remove_from_contact( $contact['id'], LeadLoop_Tags::find_id( $name ) );
				}
				/* translators: %s: tag names. */
				$result['message'] = sprintf( __( 'Removed tags: %s', 'leadloop' ), $step['tags'] );
				break;

			case 'webhook':
				$result['message'] = self::send_webhook( $step, $workflow, $contact, $submission );
				break;

			case 'wait':
				$result['outcome'] = 'wait';
				$result['delay']   = $step['amount'] * LeadLoop_Workflows::WAIT_UNITS[ $step['unit'] ];
				$result['message'] = self::wait_message( $step['amount'], $step['unit'] );
				break;

			default:
				if ( self::condition_met( $step, $contact, $submission ) ) {
					$result['message'] = __( 'Condition met: continuing.', 'leadloop' );
				} else {
					$result['outcome'] = 'stop';
					$result['message'] = __( 'Condition not met: stopped for this contact.', 'leadloop' );
				}
		}

		return $result;
	}

	/**
	 * Describes a wait for the run history.
	 *
	 * @param int    $amount How long to wait.
	 * @param string $unit   minutes, hours or days.
	 * @return string
	 */
	private static function wait_message( $amount, $unit ) {
		switch ( $unit ) {
			case 'hours':
				/* translators: %s: number of hours. */
				$text = _n( 'Waiting %s hour.', 'Waiting %s hours.', $amount, 'leadloop' );
				break;

			case 'days':
				/* translators: %s: number of days. */
				$text = _n( 'Waiting %s day.', 'Waiting %s days.', $amount, 'leadloop' );
				break;

			default:
				/* translators: %s: number of minutes. */
				$text = _n( 'Waiting %s minute.', 'Waiting %s minutes.', $amount, 'leadloop' );
		}

		return sprintf( $text, number_format_i18n( $amount ) );
	}

	/**
	 * Sends the email of an email step.
	 *
	 * @param array      $step       Step settings.
	 * @param array      $workflow   Workflow data.
	 * @param array      $contact    Contact data.
	 * @param array|null $submission Submission that started the run, if any.
	 * @return string Log message.
	 */
	private static function send_email( array $step, array $workflow, array $contact, $submission ) {
		if ( 'custom' === $step['to'] ) {
			$recipient = '' !== $step['to_address'] ? $step['to_address'] : get_option( 'admin_email' );
		} else {
			$recipient = $contact['email'];
		}

		if ( ! is_email( $recipient ) ) {
			return __( 'Email skipped: the contact has no email address.', 'leadloop' );
		}

		if ( '' === $step['subject'] && '' === $step['message'] ) {
			return __( 'Email skipped: it has no subject and no message.', 'leadloop' );
		}

		$tags = array(
			'{name}'          => $contact['name'],
			'{email}'         => $contact['email'],
			'{phone}'         => $contact['phone'],
			'{site_name}'     => LeadLoop_Mailer::site_name(),
			'{workflow_name}' => $workflow['title'],
		);

		$entry = array();
		$form  = $submission ? LeadLoop_Forms::get( $submission['form_id'] ) : null;

		if ( $form ) {
			$entry = $submission['entry'];
			$tags  = array_merge( LeadLoop_Mailer::submission_tags( $form, $entry ), $tags );
		}

		$sent = LeadLoop_Mailer::send_templated( $recipient, $step['subject'], $step['message'], $tags, $entry );

		return $sent
			/* translators: %s: email address. */
			? sprintf( __( 'Email sent to %s.', 'leadloop' ), $recipient )
			/* translators: %s: email address. */
			: sprintf( __( 'Email to %s could not be sent.', 'leadloop' ), $recipient );
	}

	/**
	 * Posts the contact, and the submission that started the run, to the URL of a webhook step.
	 *
	 * Private and local addresses are refused by WordPress.
	 *
	 * @param array      $step       Step settings.
	 * @param array      $workflow   Workflow data.
	 * @param array      $contact    Contact data.
	 * @param array|null $submission Submission that started the run, if any.
	 * @return string Log message.
	 */
	private static function send_webhook( array $step, array $workflow, array $contact, $submission ) {
		if ( '' === $step['url'] ) {
			return __( 'Webhook skipped: it has no address.', 'leadloop' );
		}

		$form    = $submission ? LeadLoop_Forms::get( $submission['form_id'] ) : null;
		$payload = array(
			'workflow'   => array(
				'id'   => $workflow['id'],
				'name' => $workflow['title'],
			),
			'contact'    => array(
				'id'    => $contact['id'],
				'name'  => $contact['name'],
				'email' => $contact['email'],
				'phone' => $contact['phone'],
				'tags'  => array_values( wp_list_pluck( LeadLoop_Tags::for_contact( $contact['id'] ), 'name' ) ),
			),
			'submission' => $submission
				? array(
					'id'         => $submission['id'],
					'form_id'    => $submission['form_id'],
					'form_title' => $form ? $form['title'] : '',
					'fields'     => $submission['entry'],
				)
				: null,
			'site_url'   => home_url( '/' ),
		);

		/**
		 * Filters the data sent by a webhook step.
		 *
		 * @param array $payload  Data sent as JSON.
		 * @param array $workflow Workflow data.
		 * @param array $contact  Contact data.
		 */
		$payload = apply_filters( 'leadloop_webhook_payload', $payload, $workflow, $contact );

		$response = wp_safe_remote_post(
			$step['url'],
			array(
				'timeout' => self::WEBHOOK_TIMEOUT,
				'headers' => array( 'Content-Type' => 'application/json; charset=utf-8' ),
				'body'    => wp_json_encode( $payload ),
			)
		);

		if ( is_wp_error( $response ) ) {
			/* translators: %s: error message. */
			return sprintf( __( 'Webhook could not be sent: %s', 'leadloop' ), $response->get_error_message() );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );

		return $code >= 200 && $code < 300
			/* translators: %d: HTTP status code. */
			? sprintf( __( 'Webhook sent (answer %d).', 'leadloop' ), $code )
			/* translators: %d: HTTP status code. */
			: sprintf( __( 'Webhook sent, but the other side answered with error %d.', 'leadloop' ), $code );
	}

	/**
	 * Evaluates a condition step.
	 *
	 * @param array      $step       Step settings.
	 * @param array      $contact    Contact data.
	 * @param array|null $submission Submission that started the run, if any.
	 * @return bool
	 */
	private static function condition_met( array $step, array $contact, $submission ) {
		if ( in_array( $step['rule'], LeadLoop_Workflows::TAG_RULES, true ) ) {
			$slugs   = wp_list_pluck( LeadLoop_Tags::for_contact( $contact['id'] ), 'slug' );
			$has_tag = in_array( LeadLoop_Tags::slug( $step['tag'] ), $slugs, true );

			return 'has_tag' === $step['rule'] ? $has_tag : ! $has_tag;
		}

		$answers = $submission ? wp_list_pluck( $submission['entry'], 'value', 'id' ) : array();
		$answer  = trim( (string) ( $answers[ $step['field_id'] ] ?? '' ) );
		$value   = trim( $step['value'] );

		switch ( $step['rule'] ) {
			case 'field_equals':
				return 0 === strcasecmp( $answer, $value );

			case 'field_not_equals':
				return 0 !== strcasecmp( $answer, $value );

			case 'field_contains':
				return '' !== $value && false !== stripos( $answer, $value );

			case 'field_greater':
				return '' !== $answer && self::to_number( $answer ) > self::to_number( $value );

			case 'field_less':
				return '' !== $answer && self::to_number( $answer ) < self::to_number( $value );

			case 'field_empty':
				return '' === $answer;

			default:
				return '' !== $answer;
		}
	}

	/**
	 * Reads the number out of a value such as "$225.00".
	 *
	 * @param string $value Value.
	 * @return float
	 */
	private static function to_number( $value ) {
		return (float) preg_replace( '/[^0-9.\-]/', '', (string) $value );
	}

	/**
	 * Builds one history line.
	 *
	 * @param string $message Message.
	 * @return array Time (GMT) and message.
	 */
	private static function log_line( $message ) {
		return array(
			'time'    => current_time( 'mysql', true ),
			'message' => $message,
		);
	}
}
