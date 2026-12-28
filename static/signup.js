// Shows the address as the name is typed. The form works without it.
const name = document.getElementById('name'), address = document.getElementById('address')
const show = () => {
  const typed = name.value.trim().toLowerCase() || 'yourname'
  address.textContent = `Your address: ${address.dataset.example.replace('yourname', () => typed)}`
}
name.addEventListener('input', show)
show()
