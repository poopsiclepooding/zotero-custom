'use strict';

const path = require('path');
const fs = require('fs-extra');
const globby = require('globby');

const { isWindows, formatDirsForMatcher, getSignatures, writeSignatures, cleanUp, onSuccess, onError, onProgress } = require('./utils');
const { dirs, symlinkDirs, copyDirs, symlinkFiles, ignoreMask } = require('./config');
const ROOT = path.resolve(__dirname, '..');


//@TODO: change signature to getSymlinks(source, options, signatures)
//		 here and elsewhere
//		 
//		 run symlinks twice, once for files (with nodir: true)
//		 once for dirs
async function getSymlinks(source, options, signatures) {
	const t1 = Date.now();
	const files = await globby(source, Object.assign({ cwd: ROOT }, options ));
	const filesToProcess = [];
	for (let f of files) {
		if (signatures[f]?.isSymlinked) {
			let dest = path.join('build', f);
			try {
				if (isWindows) {
					// Files are copied on Windows, so recopy if the source changed.
					// Directories (symlinkDirs) are only checked for existence.
					let [srcStat, destStat] = await Promise.all([fs.stat(f), fs.stat(dest)]);
					if (!srcStat.isFile()
							|| (srcStat.mtimeMs <= destStat.mtimeMs && srcStat.size === destStat.size)) {
						continue;
					}
				}
				else {
					await fs.access(dest, fs.constants.F_OK);
					continue;
				}
			}
			catch (_) {
				// not in build/, needs symlinking/copying
			}
		}
		filesToProcess.push(f);
	}
	const filesProcessedCount = filesToProcess.length;

	var f;
	while ((f = filesToProcess.pop()) != null) {
		const dest = path.join('build', f);
		try {
			if (isWindows) {
				await fs.copy(f, dest, { dereference: true });
			} else {
				await fs.ensureSymlink(f, dest);
			}
			signatures[f] = {
				isSymlinked: true
			};
			onProgress(f, dest, 'ln');
		} catch (err) {
			throw new Error(`Failed on ${f}: ${err}`);
		}
	}

	const t2 = Date.now();

	return {
		action: 'symlink',
		count: filesProcessedCount,
		outFiles: files.map(f => path.join('build', f)), // also includes files that has already been symlinked
		totalCount: files.length,
		processingTime: t2 - t1
	};
}


module.exports = getSymlinks;

if (require.main === module) {
	(async () => {
		try {
			const source = symlinkFiles
				.concat(dirs.map(d => `${d}/**`))
				.concat([`!${formatDirsForMatcher(dirs)}/**/*.js`])
				.concat([`!${formatDirsForMatcher(dirs)}/**/*.jsx`])
				.concat([`!${formatDirsForMatcher(dirs)}/**/*.scss`])
				.concat([`!${formatDirsForMatcher(copyDirs)}/**`]);

			const signatures = await getSignatures();
			onSuccess(await getSymlinks(source, { nodir: true, ignore: ignoreMask }, signatures));
			onSuccess(await getSymlinks(symlinkDirs, {}, signatures));
			onSuccess(await cleanUp(signatures));
			await writeSignatures(signatures);
		} catch (err) {
			process.exitCode = 1;
			global.isError = true;
			onError(err);
		}
	})();
}