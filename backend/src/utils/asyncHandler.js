/** Express handler wrapper: a thrown error becomes JSON { message } with error.status (default 500). */
export function asyncHandler(handler, fallbackMessage = 'Request failed.') {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      console.error(error);
      res.status(error.status || 500).json({ message: error.message || fallbackMessage });
    }
  };
}
