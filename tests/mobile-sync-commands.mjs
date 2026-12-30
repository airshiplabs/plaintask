// The browser stand-ins share the mobile sync commands. Unknown commands fall through to the page's file commands.
export function mobileSyncCommand(command, args, disk) {
  if (
    [
      'acquire_write_lock',
      'release_write_lock',
      'begin_background_flush',
      'end_background_flush',
      'reload_companions',
    ].includes(command)
  )
    return null;
  if (command === 'read_root') return disk.gone ? null : { names: ['Inbox.md', 'Tasks.md', 'Trash.md'], ignore: '' };
  if (command === 'device_name') return 'iPhone';
  if (command === 'sync_generation') return disk.generation ?? 0;
  if (command === 'read_sync_record') return disk[args.name] ?? null;
  if (command === 'write_sync_record') {
    disk[args.name] = args.text;
    return null;
  }
  if (command === 'publish_sync_status') {
    disk.status = JSON.parse(args.text);
    return null;
  }
  if (command === 'sign_out_sync') {
    delete disk['device.json'];
    delete disk['state.json'];
    disk.generation = (disk.generation ?? 0) + 1;
    return null;
  }
  if (command === 'sync_scan')
    return ['Inbox.md', 'Tasks.md', 'Trash.md'].map((path) => ({
      path,
      size: disk[path.split('.')[0].toLowerCase()].length,
      modified: 1,
    }));
  if (command === 'sync_read') return disk[args.path.split('.')[0].toLowerCase()] ?? null;
  if (command === 'sync_write' || command === 'sync_remove') {
    disk[args.path.split('.')[0].toLowerCase()] = args.text ?? '';
    return null;
  }
}
