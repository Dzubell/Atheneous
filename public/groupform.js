import { el } from './ui.js';

export const newCode = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);

// Name, bio and privacy fields, shared by the create page and the owner's settings.
export function groupForm(initial, submitText, onSubmit) {
  const name = el('input', { required: true, maxLength: 60, value: initial.name });
  const bio = el('textarea', { maxLength: 200, rows: 3, value: initial.bio });
  const radio = (value, label, hint) => el('label', { className: 'option' },
    el('input', { type: 'radio', name: 'privacy', value, checked: initial.privacy === value }),
    el('span', {}, el('strong', {}, label), el('br'), hint));
  const submit = el('button', { type: 'submit' }, submitText);
  const form = el('form', { className: 'card' },
    el('label', {}, 'Tên nhóm', name),
    el('label', {}, 'Mô tả (không bắt buộc)', bio),
    el('fieldset', {}, el('legend', {}, 'Quyền riêng tư'),
      radio('public', 'Công khai', 'Hiện trong mục Khám phá, ai cũng vào được.'),
      radio('private', 'Riêng tư', 'Chỉ vào được bằng mã mời, không hiện ở đâu.')),
    submit);
  form.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    try {
      const values = { name: name.value.trim(), bio: bio.value.trim(), privacy: form.elements.privacy.value };
      if (!values.name) throw new Error('Tên nhóm không được để trống.');
      await onSubmit(values);
    } catch (err) { alert(err.message); }
    submit.disabled = false;
  };
  return form;
}
