"use strict";

const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(require("path").join(__dirname, "..", "codex-zotero-bridge", "bootstrap.js"), "utf8");
const context = {
	console,
	Components: {interfaces: {nsIFile: {}}},
	Services: {dirsvc: {get(key) {assert.strictEqual(key, "Home"); return {path: "/fake-home"};}}},
	PathUtils: {join(...parts) {assert(parts.every(p => typeof p === "string")); return parts.join("/");}},
	IOUtils: {async exists() {return true;}, async readUTF8(path) {
		assert.strictEqual(path, "/fake-home/.codex-zotero-bridge/token");
		return "test-token-value-not-a-real-secret-for-startup";
	}},
	Zotero: {
		version: "9.test",
		Libraries: {userLibraryID: 1},
		initializationPromise: Promise.resolve(),
		Server: {Endpoints: {}},
		debug() {}
	}
};
vm.createContext(context);
vm.runInContext(source, context);

const bridge = context.CodexZoteroBridge;
assert(bridge, "bridge global missing");
assert.strictEqual(bridge.ENDPOINT, "/codex/execute");
assert.strictEqual(bridge.secureEqual("same-value", "same-value"), true);
assert.strictEqual(bridge.secureEqual("same-value", "different"), false);

async function storedFileTests() {
	const LINK = {imported_file: 0, imported_url: 1, linked_file: 2, linked_url: 3, embedded_image: 4};
	const plain = value => JSON.parse(JSON.stringify(value));
	const rejects = (promise, code, check = () => true) => assert.rejects(
		promise, error => error.code === code && check(error), "expected " + code
	);
	const items = new Map();
	const calls = [];
	const files = new Map();
	const cloudOnly = new Set();
	let nextID = 100;
	const add = (key, type, extra = {}) => {
		const item = Object.assign({
			id: nextID++, key, type, deleted: false, parentID: null, linkMode: null, file: null,
			annotations: [], attachmentSyncState: 0,
			isAttachment() {return this.type === "attachment";},
			isRegularItem() {return this.type === "document";},
			isLinkedFileAttachment() {return this.linkMode === LINK.linked_file;},
			isEmbeddedImageAttachment() {return this.linkMode === LINK.embedded_image;},
			isStoredFileAttachment() {
				return [LINK.imported_file, LINK.imported_url, LINK.embedded_image].includes(this.linkMode);
			},
			get attachmentLinkMode() {return this.linkMode;},
			get attachmentContentType() {return "application/pdf";},
			async getFilePathAsync() {return this.file && files.has(this.file) ? this.file : false;},
			getAnnotations() {return this.annotations;},
			getField() {return "";},
			getCollections() {return [];}, getCreatorsJSON() {return [];}, getTags() {return [];},
			getAttachments() {
				return [...items.values()].filter(other => other.parentID === this.id).map(other => other.id);
			}
		}, extra);
		items.set(key, item);
		return item;
	};
	const linked = (key, file, extra = {}) => {
		files.set(file, 10);
		return add(key, "attachment", Object.assign({linkMode: LINK.linked_file, file}, extra));
	};
	const originals = {items: context.Zotero.Items, collections: context.Zotero.Collections};
	context.PathUtils.isAbsolute = path => path.startsWith("/");
	context.IOUtils.exists = async path => files.has(path);
	context.IOUtils.stat = async path => ({size: files.get(path)});
	context.IOUtils.read = async (path, options) => {
		calls.push(["read", path, plain(options)]);
		if (cloudOnly.has(path)) throw new Error("not downloaded");
		return [0];
	};
	context.Zotero.File = {pathToFile: path => ({path})};
	context.Zotero.Items = {
		getByLibraryAndKey: (libraryID, key) => items.get(key) || null,
		get: id => [...items.values()].find(item => item.id === id) || null,
		getAll: async (libraryID, onlyTopLevel, includeDeleted) => {
			assert.deepStrictEqual([libraryID, onlyTopLevel, includeDeleted], [1, false, true],
				"children and trashed items count in the storage quota");
			return [...items.values()];
		}
	};
	context.Zotero.Collections = {
		getByLibraryAndKey: (libraryID, key) => key === "COURSES1" ? {id: 7, key, name: "Cours", deleted: false} : null
	};
	const syncRequests = [];
	context.Zotero.logError = error => {throw error;};
	context.Zotero.Sync = {
		Runner: {setSyncTimeout: (...request) => syncRequests.push(plain(request))},
		Storage: {Local: {
			SYNC_STATE_TO_UPLOAD: 0, SYNC_STATE_TO_DOWNLOAD: 1, SYNC_STATE_IN_SYNC: 2, SYNC_STATE_FORCE_UPLOAD: 3,
			storageRemainingForLibrary: new Map(),
			getEnabledForLibrary: () => true, getModeForLibrary: () => "zfs"
		}}
	};
	let failOn = null;
	let loseAnnotationsOn = null;
	context.Zotero.Attachments = {
		linkModeToName: mode => Object.keys(LINK).find(name => LINK[name] === mode),
		getTotalFileSize: async item => {
			if (!files.has(item.file)) throw new Error("File not found");
			return files.get(item.file);
		},
		linkFromFile: async options => {
			calls.push(["link", plain(options)]);
			return {key: "LINKED" + calls.length};
		},
		importFromFile: async options => {
			calls.push(["import", plain(options)]);
			return {key: "STORED" + calls.length};
		},
		convertLinkedFileToStoredFile: async (item, options) => {
			calls.push(["convert", item.key, plain(options)]);
			if (item.key === failOn) return false;
			const file = "/storage/" + item.key + ".pdf";
			files.set(file, files.get(item.file));
			const created = add("NEW" + item.key, "attachment", {
				linkMode: LINK.imported_file, file, parentID: item.parentID,
				annotations: item.key === loseAnnotationsOn ? []
					: item.annotations.filter(annotation => !annotation.annotationIsExternal)
			});
			items.delete(item.key);
			return created;
		}
	};
	const conversions = () => calls.filter(call => call[0] === "convert").map(call => call[1]);

	const course = add("COURSE01", "document");
	linked("LINKPDF1", "/cloud/cm1.pdf", {parentID: course.id, annotations: [
		{annotationIsExternal: false}, {annotationIsExternal: false}, {annotationIsExternal: true}
	]});
	linked("LINKPDF2", "/cloud/cm2.pdf");
	add("WEBLINK1", "attachment", {linkMode: LINK.linked_url});

	assert.deepStrictEqual(plain((await bridge.handle("get_items", {itemKeys: ["COURSE01"]})).items[0].attachments), [{
		key: "LINKPDF1", title: "", contentType: "application/pdf", path: "/cloud/cm1.pdf", exists: true,
		linkMode: "linked_file", uploaded: null
	}]);

	// Aucun fichier n'est converti si une seule entrée est refusée.
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "COURSE01"]}), "NOT_A_LINKED_FILE");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "WEBLINK1"]}), "NOT_A_LINKED_FILE");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "ABSENT01"]}), "ITEM_NOT_FOUND");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "LINKPDF1"]}), "INVALID_ARGS");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: []}), "INVALID_ARGS");
	await rejects(bridge.handle("convert_to_stored", {
		attachmentKeys: Array.from({length: 51}, (_, index) => "KEY" + index)
	}), "INVALID_ARGS");
	linked("LOSTFILE", "/cloud/lost.pdf");
	files.delete("/cloud/lost.pdf");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "LOSTFILE"]}), "FILE_NOT_FOUND");
	cloudOnly.add("/cloud/cm2.pdf");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "LINKPDF2"]}), "FILE_UNREADABLE",
		error => error.details.path === "/cloud/cm2.pdf");
	cloudOnly.clear();
	assert.deepStrictEqual(conversions(), [], "a refused request must not convert anything");

	calls.length = 0;
	const converted = await bridge.handle("convert_to_stored", {attachmentKeys: ["LINKPDF1", "LINKPDF2"]});
	assert.deepStrictEqual(plain(converted), {count: 2, originalsKept: true, converted: [
		{previousKey: "LINKPDF1", key: "NEWLINKPDF1", parentKey: "COURSE01", path: "/storage/LINKPDF1.pdf",
			previousPath: "/cloud/cm1.pdf", annotations: 2},
		{previousKey: "LINKPDF2", key: "NEWLINKPDF2", parentKey: null, path: "/storage/LINKPDF2.pdf",
			previousPath: "/cloud/cm2.pdf", annotations: 0}
	]});
	assert.deepStrictEqual(calls.map(call => call[0]), ["read", "read", "convert", "convert"],
		"every file must be readable before the first conversion");
	assert(calls.filter(call => call[0] === "convert").every(call => call[2].move === false),
		"the original file must never be moved");
	assert.deepStrictEqual(calls[0][2], {offset: 9, maxBytes: 1});
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["NEWLINKPDF1"]}), "NOT_A_LINKED_FILE");

	linked("FAILPDF1", "/cloud/f1.pdf");
	linked("FAILPDF2", "/cloud/f2.pdf");
	failOn = "FAILPDF2";
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["FAILPDF2"]}), "CONVERSION_FAILED");
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["FAILPDF1", "FAILPDF2"]}), "PARTIAL_APPLY",
		error => error.details.failedKey === "FAILPDF2" && error.details.converted[0].key === "NEWFAILPDF1"
			&& error.details.cause.code === "CONVERSION_FAILED");
	failOn = null;
	linked("ANNOPDF1", "/cloud/a1.pdf", {annotations: [{annotationIsExternal: false}]});
	loseAnnotationsOn = "ANNOPDF1";
	await rejects(bridge.handle("convert_to_stored", {attachmentKeys: ["ANNOPDF1"]}), "CONVERSION_INCOMPLETE",
		error => error.details.expectedAnnotations === 1 && error.details.annotations === 0);

	files.set("/inbox/cm3.pdf", 5);
	calls.length = 0;
	assert.strictEqual((await bridge.handle("import_file", {
		absPath: "/inbox/cm3.pdf", parentKey: "COURSE01", title: " CM3 "
	})).attachmentMode, "stored");
	await bridge.handle("import_file", {absPath: "/inbox/cm3.pdf", collectionKey: "COURSES1"});
	assert.strictEqual((await bridge.handle("link_file", {
		absPath: "/inbox/cm3.pdf", parentKey: "COURSE01"
	})).attachmentMode, "linked");
	assert.deepStrictEqual(calls.filter(call => call[0] !== "read"), [
		["import", {file: {path: "/inbox/cm3.pdf"}, parentItemID: course.id, title: "CM3"}],
		["import", {file: {path: "/inbox/cm3.pdf"}, collections: [7], libraryID: 1}],
		["link", {file: {path: "/inbox/cm3.pdf"}, parentItemID: course.id}]
	]);
	await rejects(bridge.handle("import_file", {absPath: "cm3.pdf"}), "INVALID_PATH");
	await rejects(bridge.handle("import_file", {absPath: "/inbox/none.pdf"}), "FILE_NOT_FOUND");
	await rejects(bridge.handle("import_file", {absPath: "/inbox/cm3.pdf", title: " "}), "INVALID_ARGS");
	await rejects(bridge.handle("import_file", {
		absPath: "/inbox/cm3.pdf", parentKey: "COURSE01", collectionKey: "COURSES1"
	}), "INVALID_ARGS");

	let created = 0;
	context.Zotero.Item = class {
		constructor(itemType) {this.itemType = itemType; this.id = 900; this.key = null;}
		setField() {}
		addTag() {}
		async saveTx() {created++; this.key = "CREATED1";}
	};
	const document = {title: "CM3", attachments: ["/inbox/cm3.pdf"]};
	for (let [mode, expected, method] of [[undefined, "linked", "link"], ["linked", "linked", "link"], ["stored", "stored", "import"]]) {
		calls.length = 0;
		const result = await bridge.handle("create_item", mode ? {...document, attachmentMode: mode} : document);
		assert.strictEqual(result.attachmentMode, expected);
		assert.deepStrictEqual(calls.filter(call => call[0] !== "read").map(call => call[0]), [method]);
	}
	await rejects(bridge.handle("create_item", {...document, attachmentMode: "copy"}), "INVALID_ARGS");
	created = 0;
	cloudOnly.add("/inbox/cm3.pdf");
	await rejects(bridge.handle("create_item", {...document, attachmentMode: "stored"}), "FILE_UNREADABLE");
	assert.strictEqual(created, 0, "an unreadable file must not leave an empty item behind");
	cloudOnly.clear();

	items.clear();
	files.set("/storage/a.pdf", 100);
	files.set("/storage/b.pdf", 20);
	files.set("/storage/c.png", 3);
	add("REGULAR1", "document");
	linked("LINKED01", "/cloud/l1.pdf");
	linked("LINKED02", "/cloud/l2.pdf", {deleted: true});
	add("STORED01", "attachment", {linkMode: LINK.imported_file, file: "/storage/a.pdf", attachmentSyncState: 2});
	add("STORED02", "attachment", {linkMode: LINK.imported_url, file: "/storage/b.pdf", deleted: true});
	add("STORED03", "attachment", {linkMode: LINK.embedded_image, file: "/storage/c.png", attachmentSyncState: 3});
	add("STORED04", "attachment", {linkMode: LINK.imported_file, file: "/storage/absent.pdf", attachmentSyncState: 1});
	add("WEBLINK2", "attachment", {linkMode: LINK.linked_url});
	assert.deepStrictEqual(plain(await bridge.handle("storage_status", {})), {
		fileSync: {enabled: true, mode: "zotero", quotaReached: false},
		stored: {count: 4, bytes: 123, uploaded: 2, pending: 2, notLocal: 1, trashed: 1},
		linked: {count: 1}
	});
	context.Zotero.Sync.Storage.Local.storageRemainingForLibrary.set(1, 0.4);
	assert.strictEqual((await bridge.handle("storage_status", {})).fileSync.quotaReached, true);
	await rejects(bridge.handle("storage_status", {verbose: true}), "INVALID_ARGS");

	// L'effacement de l'ancienne pièce jointe ne doit pas laisser une synchronisation sans fichiers.
	const uuid = index => "123e4567-e89b-42d3-a456-42661417400" + index;
	await bridge.execute("storage_status", {}, null);
	assert.strictEqual(syncRequests.length, 0, "a read must not schedule a sync");
	await bridge.execute("convert_to_stored", {attachmentKeys: ["LINKED01"]}, uuid(1));
	await bridge.execute("convert_to_stored", {attachmentKeys: ["LINKED01"]}, uuid(1));
	assert.deepStrictEqual(syncRequests,
		[[3, false, {libraries: [1], fileLibraries: [1], fullTextLibraries: [1]}]],
		"one mutation schedules one sync that includes files, a replay schedules none");

	const commands = bridge.capabilities().commands;
	assert(commands.read.includes("storage_status"));
	assert(commands.write.includes("import_file") && commands.write.includes("convert_to_stored"));
	context.Zotero.Items = originals.items;
	context.Zotero.Collections = originals.collections;
}

(async () => {
	await context.startup();
	assert(context.Zotero.Server.Endpoints[bridge.ENDPOINT], "startup did not register the endpoint");
	const Endpoint = context.Zotero.Server.Endpoints[bridge.ENDPOINT];
	const [status, , body] = await new Endpoint().init({data: {command: "ping", token: bridge.TOKEN}});
	assert.strictEqual(status, 200);
	assert.strictEqual(JSON.parse(body).ok, true);
	context.shutdown();
	assert.strictEqual(context.Zotero.Server.Endpoints[bridge.ENDPOINT], undefined);

	const annotations = [
		{
			key: "ANN00002", deleted: false, annotationType: "highlight",
			annotationText: "Second passage", annotationComment: "À revoir",
			annotationColor: "#ffd400", annotationPageLabel: "3",
			annotationSortIndex: "00002", annotationAuthorName: "Utilisateur",
			annotationPosition: JSON.stringify({pageIndex: 2, rects: [[1, 2, 3, 4]]}),
			dateAdded: "2026-09-17", dateModified: "2026-09-17",
			getTags() {return [{tag: "important"}];}
		},
		{
			key: "ANN00001", deleted: false, annotationType: "underline",
			annotationText: "Premier passage", annotationComment: "",
			annotationColor: "#2ea8e5", annotationPageLabel: "2",
			annotationSortIndex: "00001", annotationPosition: JSON.stringify({pageIndex: 1}),
			getTags() {return [];}
		}
	];
	const attachment = {
		id: 20, key: "ATTACH01", deleted: false, attachmentContentType: "application/pdf",
		isAttachment() {return true;},
		isRegularItem() {return false;},
		getField(field) {assert.strictEqual(field, "title"); return "Cours annoté.pdf";},
		getAnnotations() {return annotations;}
	};
	const regularItem = {
		id: 10, key: "ITEM0001", deleted: false,
		isAttachment() {return false;},
		isRegularItem() {return true;},
		getAttachments(includeTrashed) {assert.strictEqual(includeTrashed, false); return [20];}
	};
	context.Zotero.Items = {
		getByLibraryAndKey(libraryID, key) {
			assert.strictEqual(libraryID, 1);
			return key === regularItem.key ? regularItem : key === attachment.key ? attachment : null;
		},
		get(id) {return id === attachment.id ? attachment : null;}
	};
	const annotationResult = await bridge.handle("get_annotations", {
		itemKey: regularItem.key,
		commentsOnly: true,
		colors: ["#FFD400"],
		limit: 10
	});
	assert.strictEqual(annotationResult.total, 1);
	assert.strictEqual(annotationResult.attachments[0].annotationCount, 2);
	assert.strictEqual(annotationResult.annotations[0].key, "ANN00002");
	assert.strictEqual(annotationResult.annotations[0].pageIndex, 2);
	assert.strictEqual("position" in annotationResult.annotations[0], false,
		"annotation geometry should be omitted by default");

	const positionedResult = await bridge.handle("get_annotations", {
		itemKey: attachment.key,
		types: ["highlight"],
		includePosition: true,
		limit: 1
	});
	assert.deepStrictEqual(
		JSON.parse(JSON.stringify(positionedResult.annotations[0].position)),
		{pageIndex: 2, rects: [[1, 2, 3, 4]]}
	);

	const makeCollection = (key, name, parentKey = null, deleted = false) => ({
		key, name, parentKey, deleted, saves: 0,
		async saveTx() {this.saves++;}
	});
	const collections = [
		makeCollection("SCIENCE1", "Sciences"),
		makeCollection("GENOMIC1", "Genomique", "SCIENCE1"),
		makeCollection("SEQUENC1", "Séquences", "SCIENCE1"),
		makeCollection("BIOLOGY1", "Biologie"),
		makeCollection("GENOMIC2", "Génomique", "BIOLOGY1"),
		makeCollection("TRASHED1", "Ancienne", "SCIENCE1", true)
	];
	context.Zotero.Collections = {
		getByLibraryAndKey(libraryID, key) {
			assert.strictEqual(libraryID, 1);
			return collections.find(collection => collection.key === key) || null;
		},
		getByLibrary(libraryID, recursive) {
			assert.strictEqual(libraryID, 1);
			assert.strictEqual(recursive, true);
			return collections;
		}
	};
	const genomic = collections[1];
	const renamed = await bridge.handle("rename_collection", {collectionKey: "GENOMIC1", name: "  Génomique  "});
	assert.strictEqual(genomic.name, "Génomique", "name should be trimmed and applied");
	assert.strictEqual(genomic.saves, 1);
	assert.deepStrictEqual(JSON.parse(JSON.stringify(renamed)), {
		collection: {key: "GENOMIC1", name: "Génomique", parentKey: "SCIENCE1", path: ["Sciences", "Génomique"]},
		previousName: "Genomique",
		previousPath: ["Sciences", "Genomique"],
		changed: true
	}, "a homonym under another parent must not block the rename");

	const unchanged = await bridge.handle("rename_collection", {collectionKey: "GENOMIC1", name: "Génomique"});
	assert.strictEqual(unchanged.changed, false);
	assert.strictEqual(genomic.saves, 1, "an unchanged name must not be saved again");

	await assert.rejects(
		bridge.handle("rename_collection", {collectionKey: "SEQUENC1", name: "Génomique"}),
		error => error.code === "COLLECTION_NAME_CONFLICT" && error.details.conflictKey === "GENOMIC1"
	);
	assert.strictEqual(collections[2].name, "Séquences", "a conflicting rename must not write");
	assert.strictEqual(collections[2].saves, 0);

	const revived = await bridge.handle("rename_collection", {collectionKey: "SEQUENC1", name: "Ancienne"});
	assert.strictEqual(revived.changed, true, "a trashed sibling must not block the rename");
	await assert.rejects(
		bridge.handle("rename_collection", {collectionKey: "TRASHED1", name: "Autre"}),
		error => error.code === "COLLECTION_NOT_FOUND"
	);
	await assert.rejects(
		bridge.handle("rename_collection", {collectionKey: "BIOLOGY1", name: "   "}),
		error => error.code === "INVALID_ARGS"
	);
	await bridge.validate("batch", {ops: [
		{command: "rename_collection", args: {collectionKey: "BIOLOGY1", name: "Biologie générale"}}
	]});
	assert(bridge.capabilities().commands.write.includes("rename_collection"));

	await storedFileTests();

	let calls = 0;
	bridge.WRITE_COMMANDS = new Set(["mutate"]);
	bridge.handle = async (command, args) => {
		calls++;
		return {command, args, calls};
	};
	const requestId = "123e4567-e89b-42d3-a456-426614174000";
	const first = await bridge.execute("mutate", {value: 1}, requestId);
	const replay = await bridge.execute("mutate", {value: 1}, requestId);
	assert.deepStrictEqual(first, replay);
	assert.strictEqual(calls, 1, "idempotent replay executed twice");

	await assert.rejects(
		bridge.execute("mutate", {value: 2}, requestId),
		error => error.code === "REQUEST_ID_CONFLICT"
	);
	console.log("bridge tests: OK");
})().catch(error => {
	console.error(error);
	process.exit(1);
});
