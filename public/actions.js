// Declarative event handlers, so pages need no inline handler attributes and the
// Content-Security-Policy can forbid inline scripts (no 'unsafe-inline' in script-src).
//
// Write the handler as a data attribute that names a global function and its arguments:
//   <button data-on-click='["editMember","@data.id"]'>編輯</button>
//   <a data-on-click='[["showPanel","members"],["loadMembers"]]'>社員</a>   (several calls, in order)
// Supported events: data-on-click, data-on-change, data-on-input, data-on-submit, data-on-keydown.
// Arguments are plain JSON values, except these strings, which are read when the event fires:
//   "@event" the event        "@el" the element          "@value" element.value
//   "@checked" element.checked "@text" element.textContent "@data.<key>" element.dataset[key]
// The function is called with `this` set to the element, like an inline handler.
// Nothing is evaluated, and only the page actions listed in ACTIONS can be called, by name.
// The list matters: without it, HTML that slipped past escaping could still call any global
// (fetch, open, updateUser…) through a data-on-* attribute. tests/csp.test.js checks that
// every action the pages use is listed; add new ones here (or with ClubActions.allow in a script).
(function () {
    'use strict';
    if (window.ClubActions) return;

    var EVENTS = ['click', 'change', 'input', 'submit', 'keydown'];
    var NAME = /^[A-Za-z_$][\w$]*$/;
    var ACTIONS = new Set([
        'addBudgetRow', 'addNoteLink', 'adoptAmendment', 'applyBulkMembers', 'changePassword',
        'closeAmendment', 'closeAmendmentForm', 'closePageForm', 'closePostForm', 'closeWindow',
        'createFeeReceipt', 'createNote', 'createUser', 'deleteBulkMembers', 'deleteFeeReceipt',
        'deleteMember', 'deleteNote', 'deletePage', 'deletePost', 'deleteRejectedFinance', 'editEquipment',
        'editMember', 'editPage', 'editPost', 'exportFinanceCsv', 'fillFeeAmount', 'fillFeePayer',
        'importBudgets', 'importFinanceLedger', 'insertCodeBlockMD', 'insertCodeInlineMD', 'insertImageMD',
        'insertLinkMD', 'insertMD', 'insertTableMD', 'invalidateMemberImport', 'loadAdminEvents',
        'loadAdminFlights', 'loadEquipment', 'loadFiles', 'loadFinance', 'loadForms', 'loadMembers',
        'loadMyMember', 'loadNotes', 'loadRegulations', 'loadUsers', 'logout', 'matchBudgets',
        'openAdoptForm', 'openAmendmentForm', 'openPageForm', 'openPostForm', 'previewMemberImport',
        'printPage', 'printSelectedEquipmentLabels', 'recordSchoolApproval', 'removeClosest',
        'removeMemberImportRow', 'removeParent', 'renderAmendmentDiff', 'renderRegulations',
        'resetEquipmentForm', 'resetMemberForm', 'reviewFinance', 'saveBudgets', 'saveEquipment',
        'saveFinanceTransaction', 'saveHomepage', 'saveMember', 'savePage', 'savePost', 'searchRegulation',
        'setTransactionBudget', 'showEquipmentHistory', 'showPanel', 'showWhenValue', 'startAccountFor',
        'startFeeFor', 'submitAmendment', 'submitMemberImport', 'syncAmendmentForm', 'syncMemberForm',
        'toggleAdminMenu', 'toggleAllEquipment', 'toggleAllMembers', 'toggleMember', 'togglePreview',
        'updateEquipmentSelectedCount', 'updateLivePreview', 'updateMemberImport', 'updateThresholdHint'
    ]);

    function argValue(arg, el, event) {
        if (typeof arg !== 'string' || arg.charAt(0) !== '@') return arg;
        if (arg === '@event') return event;
        if (arg === '@el') return el;
        if (arg === '@value') return el.value;
        if (arg === '@checked') return el.checked;
        if (arg === '@text') return el.textContent;
        if (arg.indexOf('@data.') === 0) return el.dataset[arg.slice(6)];
        return arg;
    }

    function parse(spec) {
        var calls;
        try { calls = JSON.parse(spec); } catch (error) { return []; }
        if (!Array.isArray(calls) || !calls.length) return [];
        return Array.isArray(calls[0]) ? calls : [calls];
    }

    function run(spec, el, event) {
        parse(spec).forEach(function (call) {
            var name = call[0];
            // Own properties only: global functions, never inherited ones such as constructor.
            var fn = typeof name === 'string' && NAME.test(name) && ACTIONS.has(name) && Object.prototype.hasOwnProperty.call(window, name) ? window[name] : null;
            if (typeof fn !== 'function') { console.error('Unknown page action:', name); return; }
            fn.apply(el, call.slice(1).map(function (arg) { return argValue(arg, el, event); }));
        });
    }

    // Capture phase on the document: runs even when a later listener stops the event from bubbling,
    // and before the element's own listeners, in the same order an inline handler ran.
    EVENTS.forEach(function (type) {
        var attr = 'data-on-' + type;
        document.addEventListener(type, function (event) {
            var target = event.target;
            var el = target && target.closest ? target.closest('[' + attr + ']') : null;
            if (el) run(el.getAttribute(attr), el, event);
        }, true);
    });

    // Small helpers for what inline handlers used to write out as code.
    window.printPage = function () { window.print(); };
    window.closeWindow = function () { window.close(); };
    window.reloadPage = function () { window.location.reload(); };
    window.removeParent = function (el) { if (el && el.parentElement) el.parentElement.remove(); };
    window.removeClosest = function (el, selector) { var target = el && el.closest(selector); if (target) target.remove(); };
    window.showWhenValue = function (id, el, value) {
        var target = document.getElementById(id);
        if (target) target.style.display = el.value === value ? '' : 'none';
    };

    // Scripts (not markup) may add actions of their own.
    function allow() { for (var i = 0; i < arguments.length; i++) if (NAME.test(arguments[i])) ACTIONS.add(arguments[i]); }
    function names() { return Array.from(ACTIONS); }

    window.ClubActions = { run: run, parse: parse, allow: allow, names: names };
})();
