<template>
  <!--
    All in One Accessibility® settings, opened from the admin bar.
    The settings page is its own HTML document (index.js -> views/layout.ejs),
    shown here in an iframe so the admin UI and the page never share CSS or scripts.
  -->
  <AposModal
    class="aioa-settings-modal"
    :modal="modal"
    modal-title="All in One Accessibility"
    @esc="close"
    @no-modal="$emit('safe-close')"
    @inactive="modal.active = false"
    @show-modal="modal.showModal = true"
  >
    <template #secondaryControls>
      <AposButton
        type="default"
        label="apostrophe:close"
        @click="close"
      />
    </template>
    <template #primaryControls>
      <AposButton
        type="primary"
        label="Open in new tab"
        icon="link-external-icon"
        :disabled="!settingsUrl"
        @click="openInNewTab"
      />
    </template>
    <template #main>
      <AposModalBody>
        <template #bodyMain>
          <div class="aioa-settings-modal__body">
            <iframe
              v-if="settingsUrl"
              class="aioa-settings-modal__frame"
              :src="settingsUrl"
              title="All in One Accessibility settings"
            />
            <p
              v-else
              class="aioa-settings-modal__message"
            >
              Only admins can change the All in One Accessibility settings.
            </p>
          </div>
        </template>
      </AposModalBody>
    </template>
  </AposModal>
</template>

<script>
export default {
  name: 'AllInOneAccessibilitySettings',
  props: {
    moduleName: {
      type: String,
      required: true
    }
  },
  emits: [ 'safe-close' ],
  data() {
    return {
      modal: {
        active: false,
        showModal: false,
        type: 'overlay'
      }
    };
  },
  computed: {
    // From getBrowserData() in index.js (admins only)
    settingsUrl() {
      const data = window.apos.modules[this.moduleName];
      return (data && data.settingsUrl) || '';
    }
  },
  mounted() {
    this.modal.active = true;
    // The website's own widget button sits above every modal: hide it while the settings are open
    document.documentElement.classList.add('aioa-settings-open');
  },
  unmounted() {
    document.documentElement.classList.remove('aioa-settings-open');
  },
  methods: {
    openInNewTab() {
      window.open(this.settingsUrl, '_blank', 'noopener');
    },
    close() {
      this.modal.showModal = false;
    }
  }
};
</script>

<style lang="scss">
  // Doubled class: wins over the padding rules of AposModalBody
  .aioa-settings-modal.aioa-settings-modal {
    .apos-modal__main .apos-modal__body {
      overflow: hidden;
      padding: 0;
    }

    .apos-modal__body-inner,
    .apos-modal__body-main {
      height: 100%;
      max-width: none;
      margin: 0;
      padding: 0;
    }
  }

  .aioa-settings-modal__body {
    display: flex;
    height: 100%;
    min-height: 70vh;
  }

  .aioa-settings-modal__frame {
    flex: 1;
    width: 100%;
    border: 0;
  }

  // The widget on the website behind the modal (added by views/scriptTag.html)
  .aioa-settings-open .aioa-widget-wrapper,
  .aioa-settings-open #accessibility_tooltip {
    visibility: hidden !important;
  }

  .aioa-settings-modal__message {
    margin: 40px auto;
    color: var(--a-text-primary);
  }
</style>
