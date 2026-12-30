preferences-window =
    .title = { -app-name } Settings

preferences-appearance-title = Appearance and Language

preferences-auto-recognize-files =
    .label = Automatically retrieve metadata for PDFs and ebooks

preferences-file-renaming-title = File Renaming
preferences-file-renaming-intro =
    { -app-name } can automatically rename files based on the details of the parent item (title, author, etc.) and keep the filenames in sync as you make changes. Downloaded files are always initially named based on the parent item.
preferences-file-renaming-configure-button =
    .label = Configure File Renaming…

preferences-attachment-titles-title = Attachment Titles
preferences-attachment-titles-intro = Attachment titles are <label data-l10n-name="wiki-link">different from filenames</label>. To support some workflows, { -app-name } can show filenames instead of attachment titles in the items list.
preferences-attachment-titles-show-filenames =
    .label = Show attachment filenames in the items list

preferences-reader-title = Reader
preferences-reader-open-epubs-using = Open EPUBs using
preferences-reader-open-snapshots-using = Open snapshots using
preferences-reader-open-in-new-window =
    .label = Open files in new windows instead of tabs
preferences-reader-auto-disable-tool =
    .label = Turn off note, text, and image annotation tools after each use
preferences-reader-ebook-font = Ebook font:
preferences-reader-ebook-hyphenate =
    .label = Enable automatic hyphenation

preferences-read-aloud-title = Read Aloud
preferences-read-aloud-highlight-granularity = Highlight current
preferences-read-aloud-highlight-granularity-paragraph =
    .label = paragraph
preferences-read-aloud-highlight-granularity-sentence =
    .label = sentence
preferences-read-aloud-highlight-granularity-word =
    .label = word

preferences-note-title = Notes
preferences-note-open-in-new-window =
    .label = Open notes in new windows instead of tabs

preferences-color-scheme = Color Scheme:
preferences-color-scheme-auto =
    .label = Automatic
preferences-color-scheme-light =
    .label = Light
preferences-color-scheme-dark =
    .label = Dark

preferences-theme = Theme:
preferences-theme-default =
    .label = Default
preferences-theme-cyberpunk =
    .label = Cyberpunk
preferences-theme-gruvbox-dark =
    .label = Gruvbox Dark
preferences-theme-nord =
    .label = Nord
preferences-theme-dracula =
    .label = Dracula
preferences-theme-catppuccin-mocha =
    .label = Catppuccin Mocha
preferences-theme-solarized-light =
    .label = Solarized Light

preferences-item-pane-header = Item Pane Header:
preferences-item-pane-header-style = Header Citation Style:
preferences-item-pane-header-locale = Header Language:
preferences-item-pane-header-missing-style = Missing style: <{ $shortName }>

preferences-locate-library-lookup-intro = Library Lookup can find a resource online using your library’s OpenURL resolver.
preferences-locate-resolver = Resolver:
preferences-locate-base-url = Base URL:

preferences-quickCopy-minus =
    .aria-label = { general-remove }
    .label = { $label }
preferences-quickCopy-plus =
    .aria-label = { general-add }
    .label = { $label }

preferences-styleManager-intro = { -app-name } can generate citations and bibliographies in over 10,000 citation styles. Add styles here to make them available when selecting styles throughout { -app-name }.
preferences-styleManager-get-additional-styles =
    .label = Get Additional Styles…
preferences-styleManager-restore-default =
    .label = Restore Default Styles…
preferences-styleManager-add-from-file =
    .tooltiptext = Add a style from a file
    .label = Add from File…
preferences-styleManager-remove = Press { delete-or-backspace } to remove this style.
preferences-citation-dialog = Citation Dialog
preferences-citation-dialog-mode = Citation Dialog Mode:
preferences-citation-dialog-mode-last-used =
    .label = Last Used
preferences-citation-dialog-mode-list =
    .label = List Mode
preferences-citation-dialog-mode-library =
    .label = Library Mode

preferences-advanced-enable-local-api =
    .label = Allow other applications on this computer to communicate with { -app-name }
preferences-advanced-local-api-available = Available at <code data-l10n-name="url">{ $url }</span>
preferences-advanced-local-api-clear-authorizations =
    .label = Clear Write Authorizations
preferences-advanced-server-disabled = The { -app-name } HTTP server is disabled.
preferences-advanced-server-enable-and-restart =
    .label = Enable and Restart
preferences-advanced-language-and-region-title = Language and Region
preferences-advanced-enable-bidi-ui =
    .label = Enable bidirectional text editing utilities
preferences-advanced-data-dir =
    .value = Data Directory:
preferences-advanced-reset-data-dir =
    .label = Revert to Default Location…
preferences-advanced-custom-data-dir =
    .label = Use Custom Location…
preferences-advanced-default-data-dir =
    .value = (Default: { $directory })
    .aria-label = Default location

preferences-pane-account = Account

-preferences-sync-data-syncing = Data Syncing
preferences-sync-data-syncing-groupbox =
    .aria-label = { -preferences-sync-data-syncing }
preferences-sync-data-syncing-heading = { -preferences-sync-data-syncing }
preferences-sync-data-syncing-description = Log in with your { -app-name } account to sync your data between devices, collaborate with others, and more.
preferences-sync-settings-heading = Sync
preferences-sync-settings-intro = { -app-name } can sync your library data and files across devices. <label data-l10n-name="sync-link">Learn more</label>
preferences-sync-reset-heading = Sync Reset
preferences-sync-fileSyncing-groups =
    .label = Sync attachment files in group libraries using { -app-name } Storage
preferences-sync-fileSyncing-tos = By using { -app-name } Storage, you agree to become bound by its <label data-l10n-name="terms-link">terms and conditions</label>.
preferences-account-log-out =
    .label = Log Out…

preferences-sync-reset-restore-to-server-body = { -app-name } will replace “{ $libraryName }” on { $domain } with data from this computer.
preferences-sync-reset-restore-to-server-deleted-items-text = { $remoteItemsDeletedCount } { $remoteItemsDeletedCount ->
        [one] item
        *[other] items
    } in the online library will be permanently deleted.
preferences-sync-reset-restore-to-server-remaining-items-text = { general-sentence-separator }{ $localItemsCount ->
        [0] The library on this computer and the online library will be empty.
        [one] 1 item will remain on this computer and in the online library.
        *[other] { $localItemsCount } items will remain on this computer and in the online library.
    }
preferences-sync-reset-restore-to-server-checkbox-label = { $remoteItemsDeletedCount ->
        [one] Delete 1 item
        *[other] Delete { $remoteItemsDeletedCount } items
    }
preferences-sync-reset-restore-to-server-confirmation-text = delete online library
preferences-sync-reset-restore-to-server-yes = Replace Data in Online Library

preferences-account-log-in =
    .label = Log In
preferences-account-waiting-for-login =
    .value = Waiting for login…
preferences-account-cancel-button =
    .label = { general-cancel }

preferences-account-logged-out-status =
    .value = (logged out)

preferences-account-email-label =
    .value = Email:

preferences-account-switch-accounts =
    .label = Switch Accounts…
preferences-account-switch-text =
    Switching to a different account will remove all { -app-name } data on this computer. Before continuing, make sure all data and files you wish to keep have been synced with the “{ $username }” account or you have a backup of your { -app-name } data directory.
preferences-account-switch-confirmation-text = remove local data
preferences-account-switch-accept = Remove Data and Restart

fulltext-index-status-indexing = Indexing { $indexed } of { $total }…
fulltext-index-status-complete = Search index is up to date
fulltext-stats-attachments-indexed = Attachments indexed:
fulltext-stats-partially-indexed = Partially indexed:
fulltext-stats-not-available = Full-text content or file not available:
fulltext-stats-notes-indexed = Notes indexed:

preferences-pane-backup = Backup
preferences-backup-heading = Cloud Backup
preferences-backup-description = Back up your { -app-name } database and attachment files to your own storage. Files you delete stay in the backup.
preferences-backup-target =
    .value = Backup target:
preferences-backup-add =
    .label = New…
preferences-backup-remove =
    .label = Remove
preferences-backup-new-target-name = New Target
preferences-backup-name =
    .value = Name:
preferences-backup-interval =
    .value = Every (minutes):
preferences-backup-enabled =
    .label = Back up automatically
preferences-backup-s3-endpoint =
    .value = Endpoint:
preferences-backup-s3-region =
    .value = Region:
preferences-backup-s3-bucket =
    .value = Bucket:
preferences-backup-s3-prefix =
    .value = Folder in bucket:
preferences-backup-s3-access-key =
    .value = Access key ID:
preferences-backup-s3-secret-key =
    .value = Secret access key:
preferences-backup-secret-saved =
    .placeholder = Saved — leave empty to keep it
preferences-backup-secret-empty =
    .placeholder = Not saved
preferences-backup-save =
    .label = Save
preferences-backup-now =
    .label = Back Up Now
preferences-backup-status-never = Not backed up yet
preferences-backup-status-running = Backing up…
preferences-backup-status-success = Last backup: { $date } — { $uploaded } files uploaded
preferences-backup-status-error = Last error: { $error }
preferences-backup-status-incomplete = Fill in all fields (the secret access key is required for a new target).
preferences-backup-confirm-remove-title = Remove Backup Target
preferences-backup-confirm-remove = Remove “{ $name }”? Files already uploaded stay in the bucket.
preferences-backup-restore =
    .label = Restore…
preferences-backup-status-restoring = Restoring… { -app-name } will restart when it’s done.
preferences-backup-status-restore-error = Restore failed: { $error }
preferences-backup-confirm-restore-title = Restore from Backup
preferences-backup-confirm-restore = Restore your library from “{ $name }”? Files that are missing here or newer in the backup are downloaded, and the backup is merged with your library — local changes newer than the backup are kept. { -app-name } will restart to finish. Your current database is kept as zotero.sqlite.before-restore.bak.

preferences-pane-ai = AI Assistant
preferences-ai-provider-heading = Model Provider
preferences-ai-provider-description = The assistant uses an OpenAI-compatible API. OpenRouter is the default, or point it at a local or self-hosted server.
preferences-ai-base-url =
    .value = API URL:
preferences-ai-api-key =
    .value = API key:
preferences-ai-key-save =
    .label = Save
preferences-ai-key-remove =
    .label = Remove
preferences-ai-key-test =
    .label = Test
preferences-ai-key-saved =
    .placeholder = Saved — leave empty to keep it
preferences-ai-key-empty =
    .placeholder = { $optional ->
        [yes] Optional — works without a key
       *[no] Not saved
    }
preferences-ai-key-missing = Enter an API key first.
preferences-ai-key-testing = Checking key…
preferences-ai-key-valid = Key works.
preferences-ai-key-invalid = Key check failed: { $error }
preferences-ai-models-heading = Models
preferences-ai-models-description = Only these models appear in the assistant’s model picker. Choose models that support tool calling.
preferences-ai-model-add-input =
    .placeholder = Model ID, e.g. provider/model-name
preferences-ai-model-add =
    .label = Add
preferences-ai-model-remove =
    .label = Remove
preferences-ai-default-model =
    .value = Default model:
preferences-ai-connections-heading = Connections
preferences-ai-connections-description = Services the assistant uses to search the web, find papers and read web pages. Keys are stored encrypted on this computer.
preferences-ai-web-search =
    .value = Web search:
preferences-ai-paper-search =
    .value = Paper search:
preferences-ai-scraper =
    .value = Page reader:
preferences-ai-provider-none =
    .label = None
preferences-ai-provider-builtin =
    .label = Built-in
preferences-ai-keys-heading = API Keys
