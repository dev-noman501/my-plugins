<?php
/**
 * Plugin Name:       LeadLoop – Form Builder & Automation
 * Description:       Build forms with drag and drop, place them anywhere with a shortcode, store every submission and send email notifications.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       leadloop
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

define( 'LEADLOOP_VERSION', '1.0.0' );
define( 'LEADLOOP_FILE', __FILE__ );
define( 'LEADLOOP_DIR', plugin_dir_path( __FILE__ ) );
define( 'LEADLOOP_URL', plugin_dir_url( __FILE__ ) );

require_once LEADLOOP_DIR . 'includes/class-leadloop-installer.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-field-types.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-calculator.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-forms.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-submissions.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-contacts.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-tags.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-contact-sync.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-rate-limiter.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-workflows.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-workflow-runs.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-workflow-engine.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-privacy.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-validator.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-mailer.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-renderer.php';
require_once LEADLOOP_DIR . 'includes/class-leadloop-rest.php';

register_activation_hook( __FILE__, array( 'LeadLoop_Installer', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'LeadLoop_Workflow_Engine', 'unschedule' ) );

/**
 * Returns the capability required to manage forms and submissions.
 *
 * @return string
 */
function leadloop_capability() {
	return (string) apply_filters( 'leadloop_capability', 'manage_options' );
}

/**
 * Boots the plugin once all plugins are loaded.
 */
function leadloop_boot() {
	LeadLoop_Installer::maybe_upgrade();

	add_action( 'init', array( 'LeadLoop_Forms', 'register_post_type' ) );
	add_action( 'init', array( 'LeadLoop_Workflows', 'register_post_type' ) );
	add_action( 'init', array( 'LeadLoop_Renderer', 'register' ) );
	add_action( 'rest_api_init', array( 'LeadLoop_REST', 'register_routes' ) );

	LeadLoop_Workflow_Engine::register();
	LeadLoop_Privacy::register();

	if ( is_admin() ) {
		require_once LEADLOOP_DIR . 'admin/class-leadloop-admin.php';
		LeadLoop_Admin::register();
	}
}
add_action( 'plugins_loaded', 'leadloop_boot' );
